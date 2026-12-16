"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import { AppShell } from "@/shared/ui/AppShell";
import {
  Alert,
  Badge,
  Button,
  Card,
  Input,
  Select,
} from "@/shared/ui/primitives";

import {
  MESAS_ATENDIMENTO,
  type MesaAtendimento,
} from "@/shared/previdenciario";
import type { CargoEscritorioDTO } from "@/modules/cargos/repository";

type Papel = "admin" | "advogado" | "analista" | "atendimento" | "estagiario";

interface ColaboradorItem {
  id: string;
  nome_completo: string;
  email: string;
  papel: Papel;
  status: "ativo" | "inativo";
  cargo_funcao_id?: string | null;
  email_confirmado?: boolean;
  convidado_em?: string | null;
  ultimo_acesso_em?: string | null;
  estado_acesso?: "ativo" | "convite_pendente" | "inativo";
  criado_em: string;
  desativado_em: string | null;
}

interface ApiErrorPayload {
  error?: string;
  code?: string;
  request_id?: string;
}

const PAPEIS: Papel[] = [
  "admin",
  "advogado",
  "analista",
  "atendimento",
  "estagiario",
];

function formatApiError(
  fallback: string,
  payload: ApiErrorPayload | null
): string {
  const base = payload?.error ?? fallback;
  return payload?.request_id
    ? `${base} (Protocolo: ${payload.request_id})`
    : base;
}

async function queryEquipe(): Promise<
  | {
      kind: "error";
      errorState: {
        status: number;
        code?: string;
        message: string;
        requestId?: string;
      };
    }
  | { kind: "ok"; colaboradores: ColaboradorItem[] }
> {
  try {
    const res = await fetchJsonSafe<
      ApiErrorPayload & { colaboradores?: ColaboradorItem[] }
    >("/api/colaboradores", {
      method: "GET",
      cache: "no-store",
    });

    if (!res.ok || !res.data?.colaboradores) {
      return {
        kind: "error",
        errorState: {
          status: res.status,
          code: res.data?.code,
          message: res.data?.error ?? "Falha ao carregar equipe.",
          requestId: res.data?.request_id,
        },
      };
    }

    return { kind: "ok", colaboradores: res.data.colaboradores };
  } catch {
    return {
      kind: "error",
      errorState: {
        status: 500,
        message: "Erro de comunicacao ao consultar equipe.",
      },
    };
  }
}

export default function EquipePage() {
  const [colaboradores, setColaboradores] = useState<ColaboradorItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<{
    status: number;
    code?: string;
    message: string;
    requestId?: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "info" | "warning" | "error";
    text: string;
  } | null>(null);

  const [inviteNome, setInviteNome] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [invitePapel, setInvitePapel] = useState<Papel>("analista");
  const [inviting, setInviting] = useState(false);
  const [lastInvited, setLastInvited] = useState<{
    nome: string;
    email: string;
    inviteLink?: string | null;
    emailSent?: boolean;
    smtpError?: string | null;
    sentAt?: string | null;
  } | null>(null);
  const [copiedWelcome, setCopiedWelcome] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const [offboardTarget, setOffboardTarget] =
    useState<ColaboradorItem | null>(null);
  const [offboardMotivo, setOffboardMotivo] = useState("");
  const [offboardError, setOffboardError] = useState<string | null>(null);
  const [offboarding, setOffboarding] = useState(false);
  const [deletingHistId, setDeletingHistId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"ativo" | "inativo">(
    "ativo"
  );
  const [cargos, setCargos] = useState<CargoEscritorioDTO[]>([]);
  const [novoCargoNome, setNovoCargoNome] = useState("");
  const [novoCargoMesa, setNovoCargoMesa] = useState<string>("consultor");
  const [criandoCargo, setCriandoCargo] = useState(false);

  useEffect(() => {
    if (!offboardTarget) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOffboardTarget(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [offboardTarget]);

  const loadEquipe = useCallback(async () => {
    setLoading(true);
    setErrorState(null);
    const result = await queryEquipe();
    if (result.kind === "error") {
      setErrorState(result.errorState);
      setColaboradores([]);
    } else {
      setErrorState(null);
      setColaboradores(result.colaboradores);
    }
    setLoading(false);
  }, []);

  const loadCargos = useCallback(async () => {
    const res = await fetchJsonSafe<{ cargos?: CargoEscritorioDTO[] }>(
      "/api/cargos",
      { cache: "no-store" }
    );
    if (res.ok && res.data?.cargos) {
      setCargos(res.data.cargos);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([
      queryEquipe(),
      fetchJsonSafe<{ cargos?: CargoEscritorioDTO[] }>("/api/cargos", {
        cache: "no-store",
      }),
    ]).then(([result, cargosRes]) => {
      if (!active) return;
      if (result.kind === "error") {
        setErrorState(result.errorState);
        setColaboradores([]);
      } else {
        setErrorState(null);
        setColaboradores(result.colaboradores);
      }
      if (cargosRes.ok && cargosRes.data?.cargos) {
        setCargos(cargosRes.data.cargos);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInviting(true);
    setFeedback(null);
    setErrorState(null);

    try {
      const res = await fetchJsonSafe<
        ApiErrorPayload & {
          colaborador?: ColaboradorItem & {
            invite_link?: string | null;
            email_enviado?: boolean;
          };
        }
      >("/api/colaboradores/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome_completo: inviteNome,
          email: inviteEmail,
          papel: invitePapel,
        }),
      });

      if (!res.ok) {
        setFeedback({
          tone: "error",
          text: formatApiError("Erro ao enviar convite.", res.data),
        });
        return;
      }

      const emailSent = res.data?.colaborador?.email ?? inviteEmail;
      const nomeSent = res.data?.colaborador?.nome_completo ?? inviteNome;
      const inviteLink = res.data?.colaborador?.invite_link ?? null;
      const mailOk = res.data?.colaborador?.email_enviado !== false;
      setLastInvited({
        nome: nomeSent,
        email: emailSent,
        inviteLink,
        emailSent: mailOk,
      });
      setCopiedWelcome(false);
      setInviteNome("");
      setInviteEmail("");
      setInvitePapel("analista");
      setFeedback({
        tone: mailOk ? "info" : "warning",
        text: mailOk
          ? `Convite enviado para ${emailSent}.`
          : `Colaborador cadastrado! Limite de envio de e-mail atingido no momento — copie o link direto de ativação abaixo e envie pelo WhatsApp.`,
      });
      await loadEquipe();
    } catch {
      setFeedback({
        tone: "error",
        text: "Falha de comunicacao ao enviar convite.",
      });
    } finally {
      setInviting(false);
    }
  }

  async function handlePapelChange(id: string, novoPapel: Papel) {
    setUpdatingId(id);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<ApiErrorPayload>(
        `/api/colaboradores/${id}/papel`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ papel: novoPapel }),
        }
      );

      if (!res.ok) {
        setFeedback({
          tone: "error",
          text: formatApiError("Nao foi possivel alterar papel.", res.data),
        });
        return;
      }

      setFeedback({ tone: "info", text: "Papel atualizado com sucesso." });
      await loadEquipe();
    } catch {
      setFeedback({
        tone: "error",
        text: "Erro de rede ao atualizar papel.",
      });
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleCreateCargo(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (novoCargoNome.trim().length < 2) return;
    setCriandoCargo(true);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<ApiErrorPayload>("/api/cargos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome: novoCargoNome.trim(),
          mesa_padrao: (novoCargoMesa || null) as MesaAtendimento | null,
        }),
      });
      if (!res.ok) {
        setFeedback({
          tone: "error",
          text: formatApiError("Falha ao cadastrar cargo.", res.data),
        });
        return;
      }
      setNovoCargoNome("");
      setFeedback({
        tone: "info",
        text: "Novo cargo operacional cadastrado com sucesso.",
      });
      await loadCargos();
    } finally {
      setCriandoCargo(false);
    }
  }

  async function handleCargoChange(colaboradorId: string, cargoId: string) {
    setUpdatingId(colaboradorId);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<ApiErrorPayload>(
        `/api/colaboradores/${colaboradorId}/cargo`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cargo_funcao_id: cargoId || null }),
        }
      );
      if (!res.ok) {
        setFeedback({
          tone: "error",
          text: formatApiError("Falha ao atualizar cargo.", res.data),
        });
        return;
      }
      setFeedback({
        tone: "info",
        text: "Cargo operacional do colaborador atualizado.",
      });
      await loadEquipe();
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleConfirmOffboard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!offboardTarget) return;

    setOffboarding(true);
    setOffboardError(null);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<
        ApiErrorPayload & { sessoesRevogadas?: boolean }
      >(`/api/colaboradores/${offboardTarget.id}/offboard`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ motivo: offboardMotivo }),
      });

      if (!res.ok) {
        setOffboardError(formatApiError("Falha no desligamento.", res.data));
        return;
      }

      if (res.data?.sessoesRevogadas === false) {
        setFeedback({
          tone: "warning",
          text: `Colaborador ${offboardTarget.nome_completo} inativado no banco (acesso bloqueado via RLS), mas a revogacao no Auth falhou. Verifique a chave administrativa.`,
        });
      } else {
        setFeedback({
          tone: "info",
          text: `Colaborador ${offboardTarget.nome_completo} inativado e sessoes revogadas imediatamente.`,
        });
      }

      setOffboardTarget(null);
      setOffboardMotivo("");
      setOffboardError(null);
      await loadEquipe();
    } catch {
      setOffboardError("Erro de comunicacao ao desligar colaborador.");
    } finally {
      setOffboarding(false);
    }
  }

  async function handleResendInvite(item: ColaboradorItem) {
    setResendingId(item.id);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<
        ApiErrorPayload & {
          ok?: boolean;
          mode?: string;
          email_enviado?: boolean;
          smtp_error?: string | null;
          invite_link?: string | null;
          sent_at?: string | null;
          email?: string;
          nome_completo?: string;
        }
      >(`/api/colaboradores/${item.id}/resend-invite`, {
        method: "POST",
      });

      if (!res.ok) {
        setFeedback({
          tone: res.status === 409 ? "warning" : "error",
          text: formatApiError("Nao foi possivel reenviar o convite.", res.data),
        });
        return;
      }

      const generatedLink = res.data?.invite_link ?? null;
      const mailOk = Boolean(res.data?.email_enviado);
      const smtpErr = res.data?.smtp_error ?? null;
      setLastInvited({
        nome: item.nome_completo,
        email: item.email,
        inviteLink: generatedLink,
        emailSent: mailOk,
        smtpError: smtpErr,
        sentAt: res.data?.sent_at ?? new Date().toISOString(),
      });
      setCopiedWelcome(false);
      setFeedback({
        tone: mailOk ? "info" : "warning",
        text: mailOk
          ? `E-mail disparado pelo servidor SMTP para ${item.email} (${new Date().toLocaleTimeString("pt-BR")}). Peça para conferir também a caixa de Spam.`
          : `O servidor SMTP não enviou o e-mail (${smtpErr ?? "limite ou domínio não verificado"}). Um link direto de ativação foi gerado abaixo — clique em "Copiar mensagem para WhatsApp".`,
      });
    } finally {
      setResendingId(null);
    }
  }

  async function handleDeleteHistorico(
    item: ColaboradorItem,
    isPendingInvite = false
  ) {
    const confirmed = window.confirm(
      isPendingInvite
        ? `Cancelar o convite de ${item.nome_completo} (${item.email}) e remover completamente do banco?`
        : `Remover ${item.nome_completo} da lista de colaboradores arquivados?`
    );
    if (!confirmed) return;

    setDeletingHistId(item.id);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<{
        ok?: boolean;
        mode?: "deleted" | "hidden";
        error?: string;
      }>(`/api/colaboradores/${item.id}/historico`, {
        method: "DELETE",
      });

      if (!res.ok) {
        setFeedback({
          tone: "error",
          text:
            res.data?.error ??
            "Nao foi possivel remover o colaborador do historico.",
        });
        return;
      }

      setFeedback({
        tone: "info",
        text: isPendingInvite
          ? `Convite de ${item.nome_completo} cancelado e removido completamente do sistema.`
          : res.data?.mode === "hidden"
            ? `${item.nome_completo} removido do historico visual (registros antigos de clientes preservados por auditoria).`
            : `${item.nome_completo} excluido definitivamente do banco e do Auth.`,
      });
      await loadEquipe();
    } finally {
      setDeletingHistId(null);
    }
  }

  return (
    <AppShell
      title="Equipe e Acessos"
      subtitle="Convite corporativo, definicao de papeis RBAC e desligamento imediato"
      actions={
        <Link
          href="/mfa"
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        >
          Status MFA (aal2)
        </Link>
      }
    >
      {loading ? (
        <p className="text-sm text-[var(--text-muted)]">Carregando equipe...</p>
      ) : errorState ? (
        <Alert tone="warning" className="p-6">
          <h2 className="font-semibold">
            Acesso bloqueado ({errorState.status})
          </h2>
          <p className="mt-1">{errorState.message}</p>
          {errorState.requestId ? (
            <p className="mt-1 font-mono text-xs opacity-85">
              Protocolo: {errorState.requestId}
            </p>
          ) : null}
          <div className="mt-4 flex gap-3">
            {errorState.status === 401 ? (
              <Link
                href="/login"
                className="rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--brand-primary-hover)]"
              >
                Fazer Login
              </Link>
            ) : null}
            {errorState.code === "MFA_REQUIRED" ? (
              <Link
                href="/mfa"
                className="rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--brand-primary-hover)]"
              >
                Verificar MFA (aal2)
              </Link>
            ) : null}
          </div>
        </Alert>
      ) : (
        <div className="space-y-6">
          {feedback ? (
            <Alert
              tone={feedback.tone}
              role={feedback.tone === "error" ? "alert" : "status"}
            >
              {feedback.text}
            </Alert>
          ) : null}

          <Card className="p-6">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Convidar novo colaborador
            </h2>
            <form
              onSubmit={handleInvite}
              className="mt-4 grid gap-3 sm:grid-cols-4"
            >
              <Input
                type="text"
                required
                minLength={3}
                value={inviteNome}
                onChange={(e) => setInviteNome(e.target.value)}
                placeholder="Nome completo"
              />
              <Input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="email@escritorio.com.br"
              />
              <Select
                value={invitePapel}
                onChange={(e) => setInvitePapel(e.target.value as Papel)}
              >
                {PAPEIS.map((papel) => (
                  <option key={papel} value={papel}>
                    {papel}
                  </option>
                ))}
              </Select>
              <Button type="submit" disabled={inviting}>
                {inviting ? "Enviando..." : "Enviar convite"}
              </Button>
            </form>

            {lastInvited ? (
              <div
                className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  lastInvited.emailSent
                    ? "border-emerald-500/35 bg-emerald-500/10"
                    : "border-amber-500/40 bg-amber-500/10"
                }`}
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p
                      className={`font-semibold ${
                        lastInvited.emailSent
                          ? "text-emerald-700 dark:text-emerald-300"
                          : "text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {lastInvited.emailSent
                        ? `E-mail disparado para ${lastInvited.nome} (${lastInvited.email})`
                        : `E-mail NÃO enviado pelo SMTP — link direto gerado para ${lastInvited.nome}`}
                    </p>
                    <Badge tone={lastInvited.emailSent ? "success" : "warning"}>
                      {lastInvited.emailSent ? "SMTP OK" : "Link manual"}
                    </Badge>
                  </div>
                  {lastInvited.smtpError ? (
                    <p className="font-mono text-[11px] text-amber-700 dark:text-amber-300">
                      Motivo SMTP: {lastInvited.smtpError}
                    </p>
                  ) : null}
                  <p className="text-[var(--text-secondary)]">
                    {lastInvited.emailSent
                      ? "Disparo aceito pelo servidor de e-mail. Você também pode copiar as instruções abaixo para enviar no WhatsApp."
                      : "Clique no botão ao lado para copiar a mensagem já com o link exclusivo de ativação e enviar pelo WhatsApp."}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const appUrl = window.location.origin;
                    const msg = [
                      `Olá, ${lastInvited.nome}!`,
                      "",
                      `Seu acesso ao *GestorPrev* (Sistema de Gestão Previdenciária) foi liberado.`,
                      "",
                      ...(lastInvited.inviteLink
                        ? [
                            `1. Clique no seu link exclusivo de ativação: ${lastInvited.inviteLink}`,
                          ]
                        : [
                            `1. Abra o e-mail enviado para *${lastInvited.email}* e clique em *"Ativar minha conta no GestorPrev"*.`,
                          ]),
                      `2. Ative a verificação em 2 etapas (MFA) com Google Authenticator ou similar.`,
                      `3. Depois, sempre acesse por: ${appUrl}`,
                      "",
                      `Qualquer dúvida, fale com a administração.`,
                    ].join("\n");
                    void navigator.clipboard.writeText(msg).then(() => {
                      setCopiedWelcome(true);
                      setTimeout(() => setCopiedWelcome(false), 2500);
                    });
                  }}
                >
                  {copiedWelcome
                    ? "✓ Mensagem copiada!"
                    : "Copiar mensagem para WhatsApp"}
                </Button>
              </div>
            ) : null}
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Cargos Operacionais do Escritorio
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Cadastre funcoes (ex: Consultor Previdenciario, Auxiliar
              Judiciario) vinculadas as mesas de atendimento.
            </p>
            <form
              onSubmit={handleCreateCargo}
              className="mt-3 grid gap-3 sm:grid-cols-3"
            >
              <Input
                type="text"
                required
                minLength={2}
                value={novoCargoNome}
                onChange={(e) => setNovoCargoNome(e.target.value)}
                placeholder="Ex: Auxiliar Judiciario"
              />
              <Select
                value={novoCargoMesa}
                onChange={(e) => setNovoCargoMesa(e.target.value)}
              >
                <option value="">Sem mesa padrao</option>
                {MESAS_ATENDIMENTO.map((m) => (
                  <option key={m.value} value={m.value}>
                    Mesa: {m.label}
                  </option>
                ))}
              </Select>
              <Button type="submit" variant="secondary" disabled={criandoCargo}>
                {criandoCargo ? "Salvando..." : "+ Adicionar cargo"}
              </Button>
            </form>
          </Card>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
              <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setStatusFilter("ativo")}
                  className={`rounded-md px-3 py-1 font-medium transition ${
                    statusFilter === "ativo"
                      ? "bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Ativos (
                  {colaboradores.filter((c) => c.status === "ativo").length})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter("inativo")}
                  className={`rounded-md px-3 py-1 font-medium transition ${
                    statusFilter === "inativo"
                      ? "bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Desligados / Arquivados (
                  {colaboradores.filter((c) => c.status === "inativo").length})
                </button>
              </div>
              {statusFilter === "inativo" ? (
                <p className="text-[11px] text-[var(--text-muted)]">
                  Historico preservado para auditoria LGPD e integridade de
                  casos (exclusao fisica bloqueada).
                </p>
              ) : null}
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[var(--border-subtle)] text-left text-sm">
                <thead className="bg-[var(--surface-muted)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-3">Colaborador</th>
                    <th className="px-4 py-3">E-mail</th>
                    <th className="px-4 py-3">Papel</th>
                    <th className="px-4 py-3">Cargo Operacional</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Acoes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {colaboradores
                    .filter((item) => item.status === statusFilter)
                    .map((item) => (
                    <tr
                      key={item.id}
                      className="transition hover:bg-[var(--surface-muted)]/60"
                    >
                      <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                        {item.nome_completo}
                      </td>
                      <td className="px-4 py-3 text-[var(--text-secondary)]">
                        {item.email}
                      </td>
                      <td className="px-4 py-3">
                        <Select
                          aria-label={`Papel de ${item.nome_completo}`}
                          value={item.papel}
                          disabled={
                            item.status !== "ativo" || updatingId === item.id
                          }
                          onChange={(e) =>
                            void handlePapelChange(
                              item.id,
                              e.target.value as Papel
                            )
                          }
                          className="py-1 text-xs"
                        >
                          {PAPEIS.map((papel) => (
                            <option key={papel} value={papel}>
                              {papel}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="px-4 py-3">
                        <Select
                          aria-label={`Cargo operacional de ${item.nome_completo}`}
                          value={item.cargo_funcao_id ?? ""}
                          disabled={
                            item.status !== "ativo" || updatingId === item.id
                          }
                          onChange={(e) =>
                            void handleCargoChange(item.id, e.target.value)
                          }
                          className="py-1 text-xs"
                        >
                          <option value="">Sem cargo definido</option>
                          {cargos.map((cg) => (
                            <option key={cg.id} value={cg.id}>
                              {cg.nome}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="px-4 py-3">
                        {item.estado_acesso === "convite_pendente" ? (
                          <div className="space-y-0.5">
                            <Badge tone="warning">Convite pendente</Badge>
                            <p className="text-[10px] text-[var(--text-muted)]">
                              Ainda não confirmou o link
                            </p>
                          </div>
                        ) : item.status === "ativo" ? (
                          <div className="space-y-0.5">
                            <Badge tone="success">Ativo</Badge>
                            {item.ultimo_acesso_em ? (
                              <p className="text-[10px] text-[var(--text-muted)]">
                                Acesso:{" "}
                                {new Date(
                                  item.ultimo_acesso_em
                                ).toLocaleDateString("pt-BR")}
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <Badge tone="neutral">Desligado</Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {item.estado_acesso === "convite_pendente" ? (
                          <div className="inline-flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={resendingId === item.id}
                              onClick={() => void handleResendInvite(item)}
                              title="Reenviar convite ou gerar novo link de ativação"
                              className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-text)] disabled:opacity-50"
                            >
                              {resendingId === item.id
                                ? "Enviando..."
                                : "Reenviar convite"}
                            </button>
                            <button
                              type="button"
                              disabled={deletingHistId === item.id}
                              onClick={() =>
                                void handleDeleteHistorico(item, true)
                              }
                              className="rounded-lg border border-red-300 px-2.5 py-1 text-xs font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/50"
                            >
                              {deletingHistId === item.id
                                ? "Cancelando..."
                                : "Cancelar convite"}
                            </button>
                          </div>
                        ) : item.status === "ativo" ? (
                          <div className="inline-flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={resendingId === item.id}
                              onClick={() => void handleResendInvite(item)}
                              title="Enviar link de acesso / definição de senha por e-mail"
                              className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-text)] disabled:opacity-50"
                            >
                              {resendingId === item.id
                                ? "Enviando..."
                                : "Link de senha"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOffboardTarget(item);
                                setOffboardMotivo("");
                                setOffboardError(null);
                              }}
                              className="rounded-lg border border-red-300 px-2.5 py-1 text-xs font-medium text-red-700 transition hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/50"
                            >
                              Desligar
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            <span className="text-xs text-[var(--text-muted)]">
                              Desligado em{" "}
                              {item.desativado_em
                                ? new Date(
                                    item.desativado_em
                                  ).toLocaleDateString("pt-BR")
                                : "-"}
                            </span>
                            <button
                              type="button"
                              disabled={deletingHistId === item.id}
                              onClick={() => void handleDeleteHistorico(item)}
                              className="rounded-lg border border-red-300 px-2 py-1 text-[11px] font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/50"
                            >
                              {deletingHistId === item.id
                                ? "Excluindo..."
                                : "Excluir do histórico"}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {offboardTarget ? (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="offboard-dialog-title"
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
            >
              <Card className="w-full max-w-lg border-red-300 p-6 shadow-2xl dark:border-red-800/80">
                <h3
                  id="offboard-dialog-title"
                  className="text-base font-semibold text-red-800 dark:text-red-300"
                >
                  Confirmar desligamento imediato: {offboardTarget.nome_completo}
                </h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  O colaborador perdera imediatamente o acesso via RLS e suas
                  sessoes ativas serao revogadas.
                </p>
                <form
                  onSubmit={handleConfirmOffboard}
                  className="mt-4 space-y-3"
                >
                  <Input
                    type="text"
                    required
                    minLength={3}
                    value={offboardMotivo}
                    onChange={(e) => setOffboardMotivo(e.target.value)}
                    placeholder="Motivo obrigatorio do desligamento (ex.: encerramento de contrato)"
                  />
                  {offboardError ? (
                    <Alert tone="error" role="alert" className="text-xs">
                      {offboardError}
                    </Alert>
                  ) : null}
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setOffboardTarget(null)}
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="submit"
                      variant="danger"
                      disabled={offboarding}
                    >
                      {offboarding
                        ? "Desligando..."
                        : "Confirmar desligamento imediato"}
                    </Button>
                  </div>
                </form>
              </Card>
            </div>
          ) : null}
        </div>
      )}
    </AppShell>
  );
}
