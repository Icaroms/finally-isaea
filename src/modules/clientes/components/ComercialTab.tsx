"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import {
  BENEFICIOS_CONCRETOS,
  calculateAgeFromIsoDate,
  formatDurationMs,
  getBeneficioShortLabel,
  getMesaLabel,
  MESAS_ATENDIMENTO,
  type BeneficioConcreto,
  type MesaAtendimento,
} from "@/shared/previdenciario";
import {
  IconArrowRightLeft,
  IconMessageSquare,
  IconX,
} from "@/shared/ui/icons";
import {
  Alert,
  Badge,
  Button,
  Card,
  FieldLabel,
  Select,
} from "@/shared/ui/primitives";
import {
  RichMessageContent,
  RichMessageEditor,
} from "@/modules/clientes/components/RichMessageBox";
import type { AtendimentoDiaDTO } from "@/modules/atendimentos/repository";
import type { AtendenteAtivoDTO } from "@/modules/cargos/repository";

interface ComercialTabProps {
  atendimentos: AtendimentoDiaDTO[];
  atendentes: AtendenteAtivoDTO[];
  clockOffsetMs: number;
  nowMs: number;
  onRefresh: () => Promise<void>;
}

export function ComercialTab({
  atendimentos,
  atendentes,
  clockOffsetMs,
  nowMs,
  onRefresh,
}: ComercialTabProps) {
  const [mesaFiltro, setMesaFiltro] = useState<"todas" | MesaAtendimento>(
    "todas"
  );
  const [pullingId, setPullingId] = useState<string | null>(null);
  const [showAtendidos, setShowAtendidos] = useState(false);

  // Modal de observacao/resumo
  const [noteModal, setNoteModal] = useState<{
    title: string;
    subtitle: string;
    content: string;
  } | null>(null);

  // Redirecionamento rapido (sem puxar)
  const [redirectOpenId, setRedirectOpenId] = useState<string | null>(null);
  const [redirectMesa, setRedirectMesa] =
    useState<MesaAtendimento>("consultor");
  const [redirectAlvoId, setRedirectAlvoId] = useState<string>("");
  const [redirecting, setRedirecting] = useState(false);

  // Modal Finalizar / Encaminhar
  const [finishTarget, setFinishTarget] = useState<AtendimentoDiaDTO | null>(
    null
  );
  const [resumo, setResumo] = useState("");
  const [encaminharMesa, setEncaminharMesa] = useState<string>("");
  const [beneficiosAvaliados, setBeneficiosAvaliados] = useState<
    BeneficioConcreto[]
  >([]);
  const [contratoAssinado, setContratoAssinado] = useState(false);
  const [procuracaoAssinada, setProcuracaoAssinada] = useState(false);
  const [finishing, setFinishing] = useState(false);

  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "warning";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!finishTarget && !noteModal && !redirectOpenId) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setFinishTarget(null);
        setNoteModal(null);
        setRedirectOpenId(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [finishTarget, noteModal, redirectOpenId]);

  const filtered = useMemo(() => {
    if (mesaFiltro === "todas") return atendimentos;
    return atendimentos.filter((a) => a.mesa_destino === mesaFiltro);
  }, [atendimentos, mesaFiltro]);

  const aguardando = useMemo(
    () => filtered.filter((a) => a.status === "aguardando"),
    [filtered]
  );
  const emAtendimento = useMemo(
    () => filtered.filter((a) => a.status === "em_atendimento"),
    [filtered]
  );
  const atendidos = useMemo(
    () => filtered.filter((a) => a.status === "atendido"),
    [filtered]
  );

  async function handlePuxar(item: AtendimentoDiaDTO) {
    setPullingId(item.id);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<{ error?: string }>(
        `/api/atendimentos/${item.id}/puxar`,
        { method: "POST" }
      );
      if (!res.ok) {
        setFeedback({
          tone: res.status === 409 ? "warning" : "error",
          text:
            res.data?.error ??
            "Nao foi possivel puxar este cliente para atendimento.",
        });
        await onRefresh();
        return;
      }
      setFeedback({
        tone: "success",
        text: `Voce iniciou o atendimento de ${item.cliente_nome}.`,
      });
      await onRefresh();
    } finally {
      setPullingId(null);
    }
  }

  async function handleConfirmRedirect(item: AtendimentoDiaDTO) {
    setRedirecting(true);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<{ error?: string }>(
        `/api/atendimentos/${item.id}/redirecionar`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mesa_destino: redirectMesa,
            atendente_alvo_id: redirectAlvoId || null,
          }),
        }
      );
      if (!res.ok) {
        setFeedback({
          tone: res.status === 409 ? "warning" : "error",
          text: res.data?.error ?? "Nao foi possivel redirecionar o cliente.",
        });
        await onRefresh();
        return;
      }
      setRedirectOpenId(null);
      setFeedback({
        tone: "success",
        text: `${item.cliente_nome} redirecionado para ${getMesaLabel(redirectMesa)} (tempo de espera preservado).`,
      });
      await onRefresh();
    } finally {
      setRedirecting(false);
    }
  }

  async function handleFinalizar(e: FormEvent) {
    e.preventDefault();
    if (!finishTarget) return;
    setFinishing(true);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<{ error?: string }>(
        `/api/atendimentos/${finishTarget.id}/finalizar`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            resumo_atendimento: resumo.trim() || null,
            encaminhar_mesa: encaminharMesa || null,
            beneficios_avaliados: beneficiosAvaliados,
            contrato_assinado: contratoAssinado ? true : null,
            procuracao_assinada: procuracaoAssinada ? true : null,
          }),
        }
      );

      if (!res.ok) {
        setFeedback({
          tone: "error",
          text:
            res.data?.error ?? "Nao foi possivel encerrar o atendimento.",
        });
        return;
      }

      const encMsg = encaminharMesa
        ? ` e encaminhado para ${getMesaLabel(encaminharMesa)}`
        : "";
      setFeedback({
        tone: "success",
        text: `Atendimento de ${finishTarget.cliente_nome} encerrado${encMsg}.`,
      });
      setFinishTarget(null);
      setResumo("");
      setEncaminharMesa("");
      setBeneficiosAvaliados([]);
      setContratoAssinado(false);
      setProcuracaoAssinada(false);
      await onRefresh();
    } finally {
      setFinishing(false);
    }
  }

  return (
    <div className="space-y-5">
      {feedback ? (
        <Alert
          tone={feedback.tone}
          role={feedback.tone === "error" ? "alert" : "status"}
        >
          {feedback.text}
        </Alert>
      ) : null}

      {/* Filtro das 3 Mesas (Comercial | Administradora Principal | Consultor Juridico) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMesaFiltro("todas")}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              mesaFiltro === "todas"
                ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
            }`}
          >
            Todas as Mesas (
            {
              atendimentos.filter(
                (a) => a.status === "aguardando" || a.status === "em_atendimento"
              ).length
            }
            )
          </button>

          {MESAS_ATENDIMENTO.map((mesa) => {
            const countWaiting = atendimentos.filter(
              (a) => a.mesa_destino === mesa.value && a.status === "aguardando"
            ).length;
            const countActive = atendimentos.filter(
              (a) =>
                a.mesa_destino === mesa.value && a.status === "em_atendimento"
            ).length;
            const isActive = mesaFiltro === mesa.value;
            return (
              <button
                key={mesa.value}
                type="button"
                onClick={() => setMesaFiltro(mesa.value)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  isActive
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                    : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                {mesa.label}{" "}
                <span className="opacity-85">
                  ({countWaiting} fila · {countActive} ativo)
                </span>
              </button>
            );
          })}
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void onRefresh()}
        >
          Atualizar fila
        </Button>
      </div>

      {/* Blocos Empilhados: 1. Em Atendimento -> 2. Aguardando -> 3. Atendido Hoje (colapsavel) */}
      <div className="space-y-5">
        {/* Bloco 1: Em Atendimento */}
        <Card className="p-4">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Em Atendimento
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Clientes sendo atendidos neste momento com cronometro de
                duracao.
              </p>
            </div>
            <Badge tone="brand">{emAtendimento.length}</Badge>
          </div>

          {emAtendimento.length === 0 ? (
            <p className="py-5 text-center text-xs text-[var(--text-muted)]">
              Nenhum cliente em atendimento agora.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--brand-primary)]/35 bg-[var(--brand-soft)]/25">
              {emAtendimento.map((item) => {
                const startMs = item.iniciou_atendimento_em
                  ? Date.parse(item.iniciou_atendimento_em)
                  : Date.parse(item.chegou_em);
                const durMs = nowMs + clockOffsetMs - startMs;
                const isOver2h = durMs >= 2 * 60 * 60 * 1000;
                const idade = calculateAgeFromIsoDate(
                  item.cliente_data_nascimento
                );
                const hasObs = Boolean(item.observacao_recepcao?.trim());

                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <div className="min-w-[240px] flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-[var(--text-primary)]">
                          {item.cliente_nome}
                        </p>
                        {idade !== null ? (
                          <span className="text-xs text-[var(--text-muted)]">
                            ({idade} anos)
                          </span>
                        ) : null}
                        <Badge tone="brand">
                          {getBeneficioShortLabel(
                            item.beneficio_foco ??
                              item.cliente_beneficio_interesse
                          )}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        {item.cliente_cpf_mascarado}
                        {item.cliente_telefone
                          ? ` · ${item.cliente_telefone}`
                          : ""}
                        {item.cliente_indicador_nome
                          ? ` · Ind.: ${item.cliente_indicador_nome}`
                          : ""}
                        {" · "}
                        {getMesaLabel(item.mesa_destino)} · Atendente:{" "}
                        <strong className="text-[var(--text-primary)]">
                          {item.atendente_nome ?? "-"}
                        </strong>
                        {item.atendente_cargo
                          ? ` (${item.atendente_cargo})`
                          : ""}
                      </p>
                      {isOver2h ? (
                        <p className="mt-1 text-[11px] font-medium text-red-600 dark:text-red-400">
                          Atendimento aberto ha mais de 2h. Lembre-se de
                          encerrar.
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={isOver2h ? "danger" : "brand"}>
                        Duracao: {formatDurationMs(durMs)}
                      </Badge>
                      <button
                        type="button"
                        disabled={!hasObs}
                        onClick={() =>
                          setNoteModal({
                            title: "Observacao da Recepcao",
                            subtitle: item.cliente_nome,
                            content: item.observacao_recepcao ?? "",
                          })
                        }
                        title={
                          hasObs
                            ? "Ver observacao da recepcao"
                            : "Sem observacao registrada"
                        }
                        className={`relative rounded-lg border p-1.5 transition ${
                          hasObs
                            ? "border-[var(--brand-primary)]/50 bg-[var(--brand-soft)] text-[var(--brand-text)] hover:bg-[var(--brand-primary)] hover:text-white"
                            : "cursor-default border-[var(--border-subtle)] text-[var(--text-muted)] opacity-45"
                        }`}
                      >
                        <IconMessageSquare className="h-4 w-4" />
                        {hasObs ? (
                          <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-[var(--brand-primary)]" />
                        ) : null}
                      </button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          setFinishTarget(item);
                          setResumo("");
                          setEncaminharMesa("");
                          const pre =
                            item.beneficio_foco &&
                            item.beneficio_foco !== "avaliar"
                              ? [item.beneficio_foco as BeneficioConcreto]
                              : [];
                          setBeneficiosAvaliados(pre);
                          setContratoAssinado(
                            Boolean(item.cliente_contrato_assinado)
                          );
                          setProcuracaoAssinada(
                            Boolean(item.cliente_procuracao_assinada)
                          );
                        }}
                      >
                        Encerrar / Encaminhar
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Bloco 2: Aguardando Atendimento */}
        <Card className="p-4">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Aguardando Atendimento
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Puxe para iniciar ou redirecione diretamente para outra mesa /
                colaborador sem iniciar o atendimento.
              </p>
            </div>
            <Badge tone="warning">{aguardando.length}</Badge>
          </div>

          {aguardando.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-muted)]">
              Fila vazia para esta selecao.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
              {aguardando.map((item, idx) => {
                const waitMs =
                  nowMs + clockOffsetMs - Date.parse(item.chegou_em);
                const waitMin = waitMs / 60000;
                const timerTone =
                  waitMin >= 30
                    ? "danger"
                    : waitMin >= 15
                      ? "warning"
                      : "neutral";
                const idade = calculateAgeFromIsoDate(
                  item.cliente_data_nascimento
                );
                const hasObs = Boolean(item.observacao_recepcao?.trim());
                const isRedirectOpen = redirectOpenId === item.id;

                return (
                  <div key={item.id} className="px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                      <div className="min-w-[240px] flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-[var(--text-muted)]">
                            #{idx + 1}
                          </span>
                          <p className="font-semibold text-[var(--text-primary)]">
                            {item.cliente_nome}
                          </p>
                          {idade !== null ? (
                            <span className="text-xs text-[var(--text-muted)]">
                              ({idade} anos)
                            </span>
                          ) : null}
                          <Badge tone="neutral">
                            {getMesaLabel(item.mesa_destino)}
                          </Badge>
                          <Badge tone="brand">
                            {getBeneficioShortLabel(
                              item.beneficio_foco ??
                                item.cliente_beneficio_interesse
                            )}
                          </Badge>
                          {item.atendente_alvo_nome ? (
                            <Badge tone="warning">
                              Alvo: {item.atendente_alvo_nome}
                              {item.atendente_alvo_cargo
                                ? ` (${item.atendente_alvo_cargo})`
                                : ""}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                          {item.cliente_cpf_mascarado}
                          {item.cliente_telefone
                            ? ` · ${item.cliente_telefone}`
                            : ""}
                          {item.cliente_indicador_nome
                            ? ` · Ind.: ${item.cliente_indicador_nome}`
                            : ""}
                          {item.cliente_contrato_assinado
                            ? " · Contrato OK"
                            : ""}
                          {item.cliente_procuracao_assinada
                            ? " · Procuracao OK"
                            : ""}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={timerTone}>
                          Espera: {formatDurationMs(waitMs)}
                        </Badge>

                        <button
                          type="button"
                          disabled={!hasObs}
                          onClick={() =>
                            setNoteModal({
                              title: "Observacao da Recepcao",
                              subtitle: item.cliente_nome,
                              content: item.observacao_recepcao ?? "",
                            })
                          }
                          title={
                            hasObs
                              ? "Ver observacao da recepcao"
                              : "Sem observacao registrada"
                          }
                          className={`relative rounded-lg border p-1.5 transition ${
                            hasObs
                              ? "border-[var(--brand-primary)]/50 bg-[var(--brand-soft)] text-[var(--brand-text)] hover:bg-[var(--brand-primary)] hover:text-white"
                              : "cursor-default border-[var(--border-subtle)] text-[var(--text-muted)] opacity-45"
                          }`}
                        >
                          <IconMessageSquare className="h-4 w-4" />
                          {hasObs ? (
                            <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-[var(--brand-primary)]" />
                          ) : null}
                        </button>

                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            if (isRedirectOpen) {
                              setRedirectOpenId(null);
                            } else {
                              setRedirectOpenId(item.id);
                              setRedirectMesa(item.mesa_destino);
                              setRedirectAlvoId(item.atendente_alvo_id ?? "");
                            }
                          }}
                        >
                          <IconArrowRightLeft className="h-3.5 w-3.5" />
                          Redirecionar
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          disabled={pullingId === item.id}
                          onClick={() => void handlePuxar(item)}
                        >
                          {pullingId === item.id
                            ? "Puxando..."
                            : "Puxar atendimento"}
                        </Button>
                      </div>
                    </div>

                    {/* Painel rapido de redirecionamento sem puxar */}
                    {isRedirectOpen ? (
                      <div className="mt-3 flex flex-wrap items-end gap-3 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-muted)]/60 p-3">
                        <div className="min-w-[180px] flex-1">
                          <FieldLabel>Nova mesa de atendimento</FieldLabel>
                          <Select
                            value={redirectMesa}
                            onChange={(e) =>
                              setRedirectMesa(e.target.value as MesaAtendimento)
                            }
                            className="mt-1 text-xs"
                          >
                            {MESAS_ATENDIMENTO.map((m) => (
                              <option key={m.value} value={m.value}>
                                {m.label}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div className="min-w-[220px] flex-1">
                          <FieldLabel>
                            Direcionar para colaborador (opcional)
                          </FieldLabel>
                          <Select
                            value={redirectAlvoId}
                            onChange={(e) => setRedirectAlvoId(e.target.value)}
                            className="mt-1 text-xs"
                          >
                            <option value="">
                              Qualquer colaborador da mesa
                            </option>
                            {atendentes.map((at) => (
                              <option key={at.id} value={at.id}>
                                {at.nome_completo}
                                {at.cargo_nome ? ` — ${at.cargo_nome}` : ""}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => setRedirectOpenId(null)}
                          >
                            Cancelar
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={redirecting}
                            onClick={() => void handleConfirmRedirect(item)}
                          >
                            {redirecting ? "Movendo..." : "Confirmar"}
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Bloco 3: Atendido Hoje (colapsavel, recolhido por padrao) */}
        <Card className="p-4">
          <button
            type="button"
            onClick={() => setShowAtendidos((v) => !v)}
            aria-expanded={showAtendidos}
            className="flex w-full items-center justify-between text-left"
          >
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Atendido Hoje
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {showAtendidos
                  ? "Clique para recolher os atendimentos finalizados."
                  : "Clique para expandir o historico de atendimentos finalizados hoje."}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone="success">{atendidos.length}</Badge>
              <span className="text-xs font-medium text-[var(--brand-text)]">
                {showAtendidos ? "Recolher" : "Expandir"}
              </span>
            </div>
          </button>

          {showAtendidos ? (
            atendidos.length === 0 ? (
              <p className="mt-4 py-4 text-center text-xs text-[var(--text-muted)]">
                Nenhum atendimento finalizado hoje.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
                {atendidos.map((item) => {
                  const durMs =
                    item.iniciou_atendimento_em && item.finalizou_atendimento_em
                      ? Date.parse(item.finalizou_atendimento_em) -
                        Date.parse(item.iniciou_atendimento_em)
                      : 0;
                  const waitMs = item.iniciou_atendimento_em
                    ? Date.parse(item.iniciou_atendimento_em) -
                      Date.parse(item.chegou_em)
                    : 0;
                  const hasResumo = Boolean(item.resumo_atendimento?.trim());

                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                    >
                      <div className="min-w-[220px] flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-[var(--text-primary)]">
                            {item.cliente_nome}
                          </p>
                          <Badge tone="success">Concluido</Badge>
                          {item.cliente_contrato_assinado ? (
                            <Badge tone="success">Contrato</Badge>
                          ) : null}
                          {item.cliente_procuracao_assinada ? (
                            <Badge tone="success">Procuracao</Badge>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                          {getMesaLabel(item.mesa_destino)} ·{" "}
                          {item.atendente_nome ?? "-"}
                          {item.atendente_cargo
                            ? ` (${item.atendente_cargo})`
                            : ""}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                        <span>
                          Espera: {formatDurationMs(waitMs)} · Duracao:{" "}
                          {formatDurationMs(durMs)}
                        </span>
                        <button
                          type="button"
                          disabled={!hasResumo}
                          onClick={() =>
                            setNoteModal({
                              title: "Resumo do Atendimento",
                              subtitle: item.cliente_nome,
                              content: item.resumo_atendimento ?? "",
                            })
                          }
                          title={
                            hasResumo
                              ? "Ver resumo do atendimento"
                              : "Sem resumo registrado"
                          }
                          className={`rounded-lg border p-1.5 transition ${
                            hasResumo
                              ? "border-[var(--brand-primary)]/50 bg-[var(--brand-soft)] text-[var(--brand-text)]"
                              : "cursor-default border-[var(--border-subtle)] opacity-45"
                          }`}
                        >
                          <IconMessageSquare className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : null}
        </Card>
      </div>

      {/* Modal de Observacao / Resumo */}
      {noteModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="atend-note-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
        >
          <Card className="w-full max-w-md p-5">
            <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h3
                  id="atend-note-title"
                  className="text-sm font-semibold text-[var(--text-primary)]"
                >
                  {noteModal.title}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {noteModal.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNoteModal(null)}
                aria-label="Fechar"
                className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
              >
                <IconX className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3">
              <RichMessageContent content={noteModal.content} />
            </div>
          </Card>
        </div>
      ) : null}

      {/* Modal Encerrar / Encaminhar */}
      {finishTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="finish-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
        >
          <Card className="max-h-[90vh] w-full max-w-lg overflow-y-auto p-6">
            <h3
              id="finish-dialog-title"
              className="text-base font-semibold text-[var(--text-primary)]"
            >
              Encerrar Atendimento
            </h3>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Cliente: <strong>{finishTarget.cliente_nome}</strong> (
              {getMesaLabel(finishTarget.mesa_destino)})
            </p>

            <form onSubmit={handleFinalizar} className="mt-4 space-y-4">
              <div>
                <FieldLabel>
                  Beneficio(s) avaliado(s) para o cliente (selecione 1 ou mais)
                </FieldLabel>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {BENEFICIOS_CONCRETOS.map((b) => {
                    const checked = beneficiosAvaliados.includes(b.value);
                    return (
                      <button
                        key={b.value}
                        type="button"
                        onClick={() =>
                          setBeneficiosAvaliados((prev) =>
                            checked
                              ? prev.filter((item) => item !== b.value)
                              : [...prev, b.value]
                          )
                        }
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                          checked
                            ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                            : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        {checked ? "✓ " : ""}
                        {b.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Assinatura de Contrato e Procuracao (2 checkboxes independentes) */}
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)]/40 p-3">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Documentacao assinada (sera registrada na ficha do cliente)
                </p>
                <div className="mt-2 flex flex-wrap gap-5 text-xs text-[var(--text-secondary)]">
                  <label className="inline-flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={contratoAssinado}
                      onChange={(e) => setContratoAssinado(e.target.checked)}
                      className="h-4 w-4 rounded border-[var(--border-strong)]"
                    />
                    <span>Assinatura de Contrato</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={procuracaoAssinada}
                      onChange={(e) => setProcuracaoAssinada(e.target.checked)}
                      className="h-4 w-4 rounded border-[var(--border-strong)]"
                    />
                    <span>Assinatura de Procuracao</span>
                  </label>
                </div>
              </div>

              <div>
                <FieldLabel htmlFor="finish-resumo">
                  Resumo do atendimento (opcional)
                </FieldLabel>
                <div className="mt-1">
                  <RichMessageEditor
                    id="finish-resumo"
                    rows={3}
                    value={resumo}
                    onChange={setResumo}
                    placeholder="Principais orientacoes, documentos solicitados ou proximos passos..."
                  />
                </div>
              </div>

              <div>
                <FieldLabel htmlFor="finish-encaminhar">
                  Encaminhar cliente para outra mesa nesta mesma visita?
                </FieldLabel>
                <Select
                  id="finish-encaminhar"
                  value={encaminharMesa}
                  onChange={(e) => setEncaminharMesa(e.target.value)}
                  className="mt-1"
                >
                  <option value="">Encerrar Atendimento</option>
                  {MESAS_ATENDIMENTO.filter(
                    (m) => m.value !== finishTarget.mesa_destino
                  ).map((m) => (
                    <option key={m.value} value={m.value}>
                      Encaminhar para {m.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setFinishTarget(null)}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={finishing}>
                  {finishing
                    ? "Salvando..."
                    : encaminharMesa
                      ? "Encerrar e encaminhar"
                      : "Encerrar Atendimento"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
