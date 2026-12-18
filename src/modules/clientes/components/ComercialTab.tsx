"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import {
  BENEFICIOS_CONCRETOS,
  buildWhatsAppUrl,
  calculateAgeFromIsoDate,
  ETAPAS_DESFECHO,
  formatDurationMs,
  formatPhoneInput,
  getBeneficioShortLabel,
  getEtapaDesfechoMeta,
  getGovBrSituacaoLabel,
  getMesaLabel,
  getPrioridadeLabel,
  getPrioridadeNivel,
  getPrioridadeSortRank,
  getRepresentanteTipoLabel,
  GOVBR_SITUACOES,
  MESAS_ATENDIMENTO,
  type BeneficioConcreto,
  type EtapaDesfecho,
  type GovBrSituacao,
  type MesaAtendimento,
} from "@/shared/previdenciario";
import {
  IconArrowRightLeft,
  IconLock,
  IconMessageSquare,
  IconRotateCcw,
  IconWhatsApp,
} from "@/shared/ui/icons";
import {
  Alert,
  Badge,
  Button,
  Card,
  FieldLabel,
  Input,
  Select,
} from "@/shared/ui/primitives";
import { FloatingToast } from "@/shared/ui/Toast";
import { RichMessageEditor } from "@/modules/clientes/components/RichMessageBox";
import { LiveTimer } from "@/modules/clientes/components/LiveTimer";
import type { DrawerTab } from "@/modules/clientes/components/ClientDossierDrawer";
import type { AtendimentoDiaDTO } from "@/modules/atendimentos/repository";
import type { AtendenteAtivoDTO } from "@/modules/cargos/repository";

export interface ClienteSensivelResumo {
  cpf: string;
  possui_senha_gov: boolean;
  pode_ver_senha_gov: boolean;
  senha_gov: string | null;
}

interface ComercialTabProps {
  atendimentos: AtendimentoDiaDTO[];
  atendentes: AtendenteAtivoDTO[];
  clockOffsetMs: number;
  sensiveisMap?: Record<string, ClienteSensivelResumo>;
  mfaVerified?: boolean;
  onRefresh: () => Promise<void>;
  onOpenClientDrawer: (clienteId: string, tab?: DrawerTab) => void;
}

export function ComercialTab({
  atendimentos,
  atendentes,
  clockOffsetMs,
  sensiveisMap,
  mfaVerified = false,
  onRefresh,
  onOpenClientDrawer,
}: ComercialTabProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  async function copyValue(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1600);
    } catch {
      // Clipboard indisponivel
    }
  }
  const [mesaFiltro, setMesaFiltro] = useState<"todas" | MesaAtendimento>(
    "todas"
  );
  const [pullingId, setPullingId] = useState<string | null>(null);
  const [returningId, setReturningId] = useState<string | null>(null);
  const [pullOpenId, setPullOpenId] = useState<string | null>(null);
  const [pullAtendenteId, setPullAtendenteId] = useState<string>("");
  const [showAtendidos, setShowAtendidos] = useState(false);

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
  const [etapaDesfecho, setEtapaDesfecho] = useState<EtapaDesfecho | "">("");
  const [govbrSituacaoFinish, setGovbrSituacaoFinish] =
    useState<GovBrSituacao>("nao_informado");
  const [govbrObservacaoFinish, setGovbrObservacaoFinish] = useState("");
  const [resumo, setResumo] = useState("");
  const [encaminharMesa, setEncaminharMesa] = useState<string>("");
  const [beneficiosAvaliados, setBeneficiosAvaliados] = useState<
    BeneficioConcreto[]
  >([]);
  const [contratoAssinado, setContratoAssinado] = useState(false);
  const [procuracaoAssinada, setProcuracaoAssinada] = useState(false);
  const [senhaGovFinish, setSenhaGovFinish] = useState("");
  const [finishing, setFinishing] = useState(false);

  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "warning";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!finishTarget && !redirectOpenId) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setFinishTarget(null);
        setRedirectOpenId(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [finishTarget, redirectOpenId]);

  const filtered = useMemo(() => {
    if (mesaFiltro === "todas") return atendimentos;
    return atendimentos.filter((a) => a.mesa_destino === mesaFiltro);
  }, [atendimentos, mesaFiltro]);

  const aguardando = useMemo(
    () =>
      filtered
        .filter((a) => a.status === "aguardando")
        .sort((a, b) => {
          const rankDiff =
            getPrioridadeSortRank(a.prioridades) -
            getPrioridadeSortRank(b.prioridades);
          if (rankDiff !== 0) return rankDiff;
          return Date.parse(a.chegou_em) - Date.parse(b.chegou_em);
        }),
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

  async function handlePuxar(
    item: AtendimentoDiaDTO,
    atendenteId: string | null = null
  ) {
    setPullingId(item.id);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<{ error?: string }>(
        `/api/atendimentos/${item.id}/puxar`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ atendente_id: atendenteId }),
        }
      );
      if (!res.ok) {
        setFeedback({
          tone: res.status === 409 ? "warning" : "error",
          text:
            res.data?.error ??
            "Não foi possível iniciar o atendimento deste cliente.",
        });
        await onRefresh();
        return;
      }
      const chosen = atendenteId
        ? atendentes.find((a) => a.id === atendenteId)
        : null;
      setPullOpenId(null);
      setPullAtendenteId("");
      setFeedback({
        tone: "success",
        text: chosen
          ? `Atendimento de ${item.cliente_nome} iniciado para ${chosen.nome_completo}.`
          : `Você iniciou o atendimento de ${item.cliente_nome}.`,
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

  async function handleVoltarParaFila(item: AtendimentoDiaDTO) {
    setReturningId(item.id);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<{ error?: string }>(
        `/api/atendimentos/${item.id}/voltar-fila`,
        { method: "POST" }
      );
      if (!res.ok) {
        setFeedback({
          tone: "error",
          text:
            res.data?.error ??
            "Não foi possível devolver o cliente para a fila.",
        });
        return;
      }
      setFeedback({
        tone: "success",
        text: `${item.cliente_nome} voltou para a fila de ${getMesaLabel(item.mesa_destino)}.`,
      });
      await onRefresh();
    } finally {
      setReturningId(null);
    }
  }

  async function handleFinalizar(e: FormEvent) {
    e.preventDefault();
    if (!finishTarget) return;
    if (!etapaDesfecho) {
      setFeedback({
        tone: "warning",
        text: "Selecione a etapa em que o atendimento parou antes de encerrar.",
      });
      return;
    }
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
            etapa_desfecho: etapaDesfecho,
            govbr_situacao: govbrSituacaoFinish,
            govbr_observacao: govbrObservacaoFinish.trim() || null,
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

      let govWarning = "";
      if (senhaGovFinish.trim()) {
        const govRes = await fetchJsonSafe<{ error?: string }>(
          `/api/clientes/${finishTarget.cliente_id}/sensivel`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ senha_gov: senhaGovFinish.trim() }),
          }
        );
        if (!govRes.ok) {
          govWarning = ` (Atencao: senha Gov.br nao salva — ${govRes.data?.error ?? "verifique MFA"})`;
        }
      }

      const encMsg = encaminharMesa
        ? ` e encaminhado para ${getMesaLabel(encaminharMesa)}`
        : "";
      setFeedback({
        tone: govWarning ? "warning" : "success",
        text: `Atendimento de ${finishTarget.cliente_nome} encerrado${encMsg}.${govWarning}`,
      });
      setFinishTarget(null);
      setEtapaDesfecho("");
      setGovbrSituacaoFinish("nao_informado");
      setGovbrObservacaoFinish("");
      setResumo("");
      setEncaminharMesa("");
      setBeneficiosAvaliados([]);
      setContratoAssinado(false);
      setProcuracaoAssinada(false);
      setSenhaGovFinish("");
      await onRefresh();
    } finally {
      setFinishing(false);
    }
  }

  // Metricas do dia (tempo medio de espera e duracao media de atendimento)
  const metricasDia = useMemo(() => {
    const totalAguardando = atendimentos.filter(
      (a) => a.status === "aguardando"
    ).length;
    const totalEmAtendimento = atendimentos.filter(
      (a) => a.status === "em_atendimento"
    ).length;
    const totalAtendidos = atendimentos.filter(
      (a) => a.status === "atendido"
    ).length;

    const waits = atendimentos
      .filter((a) => a.iniciou_atendimento_em)
      .map(
        (a) =>
          Date.parse(a.iniciou_atendimento_em as string) -
          Date.parse(a.chegou_em)
      )
      .filter((ms) => Number.isFinite(ms) && ms >= 0);

    const durations = atendimentos
      .filter((a) => a.iniciou_atendimento_em && a.finalizou_atendimento_em)
      .map(
        (a) =>
          Date.parse(a.finalizou_atendimento_em as string) -
          Date.parse(a.iniciou_atendimento_em as string)
      )
      .filter((ms) => Number.isFinite(ms) && ms >= 0);

    const avgWaitMs =
      waits.length > 0
        ? Math.round(waits.reduce((s, v) => s + v, 0) / waits.length)
        : null;
    const avgDurMs =
      durations.length > 0
        ? Math.round(durations.reduce((s, v) => s + v, 0) / durations.length)
        : null;

    return {
      totalAguardando,
      totalEmAtendimento,
      totalAtendidos,
      avgWaitMs,
      avgDurMs,
    };
  }, [atendimentos]);

  return (
    <div className="space-y-5">
      <FloatingToast
        toast={feedback}
        onDismiss={() => setFeedback(null)}
      />
      {feedback && feedback.tone === "error" ? (
        <Alert tone="error" role="alert">
          {feedback.text}
        </Alert>
      ) : null}

      {/* Barra de Metricas do Dia */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Aguardando
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-amber-500">
            {metricasDia.totalAguardando}
          </p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Em Atendimento
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-[var(--brand-text)]">
            {metricasDia.totalEmAtendimento}
          </p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Atendidos Hoje
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-emerald-500">
            {metricasDia.totalAtendidos}
          </p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Média Espera / Duração
          </p>
          <p className="mt-1 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
            {metricasDia.avgWaitMs !== null
              ? formatDurationMs(metricasDia.avgWaitMs)
              : "—"}{" "}
            <span className="text-[var(--text-muted)]">/</span>{" "}
            {metricasDia.avgDurMs !== null
              ? formatDurationMs(metricasDia.avgDurMs)
              : "—"}
          </p>
        </Card>
      </div>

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
                const startIso = item.iniciou_atendimento_em ?? item.chegou_em;
                const idade = calculateAgeFromIsoDate(
                  item.cliente_data_nascimento
                );
                const hasObs = Boolean(item.observacao_recepcao?.trim());
                const sens = sensiveisMap?.[item.cliente_id];
                const cpfDisplay = sens?.cpf ?? item.cliente_cpf_mascarado;
                const nomeKey = `em:${item.id}:nome`;
                const cpfKey = `em:${item.id}:cpf`;
                const govKey = `em:${item.id}:gov`;
                const telKey = `em:${item.id}:tel`;
                const telFormatted = item.cliente_telefone
                  ? formatPhoneInput(item.cliente_telefone)
                  : null;
                const waUrl = buildWhatsAppUrl(item.cliente_telefone);
                const nivelPrio = getPrioridadeNivel(item.prioridades);
                const ultimaEtapaMeta = getEtapaDesfechoMeta(
                  item.ultima_etapa_cliente
                );

                return (
                  <div
                    key={item.id}
                    className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm ${
                      nivelPrio === "urgente"
                        ? "border-l-4 border-l-red-500"
                        : nivelPrio === "preferencial"
                          ? "border-l-4 border-l-amber-500"
                          : ""
                    }`}
                  >
                    <div className="min-w-[260px] flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="relative inline-block">
                          <button
                            type="button"
                            onClick={() =>
                              void copyValue(item.cliente_nome, nomeKey)
                            }
                            title="Clique para copiar o nome"
                            className="text-left font-semibold text-[var(--text-primary)] transition hover:text-[var(--brand-text)]"
                          >
                            {item.cliente_nome}
                          </button>
                          {copiedKey === nomeKey ? (
                            <span
                              role="status"
                              className="pointer-events-none absolute -top-7 left-0 z-30 whitespace-nowrap rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-md"
                            >
                              Copiado!
                            </span>
                          ) : null}
                        </span>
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
                        {item.cliente_contrato_assinado ? (
                          <Badge tone="success">Contrato</Badge>
                        ) : null}
                        {item.cliente_procuracao_assinada ? (
                          <Badge tone="success">Procuração</Badge>
                        ) : null}
                        {(item.prioridades ?? []).slice(0, 2).map((p) => (
                          <Badge
                            key={p}
                            tone={nivelPrio === "urgente" ? "danger" : "warning"}
                          >
                            {getPrioridadeLabel(p)}
                          </Badge>
                        ))}
                        {ultimaEtapaMeta ? (
                          <Badge tone={ultimaEtapaMeta.tone}>
                            Última etapa: {ultimaEtapaMeta.shortLabel}
                          </Badge>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                        <span className="relative inline-flex items-center gap-1">
                          <span>CPF:</span>
                          {sens?.cpf ? (
                            <button
                              type="button"
                              onClick={() => void copyValue(sens.cpf, cpfKey)}
                              title="Clique para copiar o CPF"
                              className="font-mono text-[var(--text-primary)] hover:text-[var(--brand-text)] hover:underline"
                            >
                              {cpfDisplay}
                            </button>
                          ) : (
                            <span className="font-mono text-[var(--text-primary)]">
                              {cpfDisplay}
                            </span>
                          )}
                          {copiedKey === cpfKey ? (
                            <span
                              role="status"
                              className="pointer-events-none absolute -top-7 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-md"
                            >
                              Copiado!
                            </span>
                          ) : null}
                        </span>

                        <span className="relative inline-flex items-center gap-1">
                          <span>Gov.br:</span>
                          {mfaVerified ? (
                            sens?.pode_ver_senha_gov ? (
                              sens.senha_gov ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void copyValue(sens.senha_gov!, govKey)
                                    }
                                    title="Clique para copiar a senha Gov.br"
                                    className="font-mono text-[var(--text-primary)] hover:text-[var(--brand-text)] hover:underline"
                                  >
                                    {sens.senha_gov}
                                  </button>
                                  {copiedKey === govKey ? (
                                    <span
                                      role="status"
                                      className="pointer-events-none absolute -top-7 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-md"
                                    >
                                      Copiado!
                                    </span>
                                  ) : null}
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenClientDrawer(item.cliente_id, "ficha")
                                  }
                                  className="text-[var(--brand-text)] hover:underline"
                                >
                                  {item.govbr_situacao &&
                                  item.govbr_situacao !== "nao_informado" &&
                                  item.govbr_situacao !== "senha_informada"
                                    ? getGovBrSituacaoLabel(item.govbr_situacao)
                                    : "+ Cadastrar"}
                                </button>
                              )
                            ) : (
                              <span>Restrito</span>
                            )
                          ) : (
                            <span>••••••••</span>
                          )}
                        </span>

                        {telFormatted ? (
                          <span className="relative inline-flex items-center gap-1">
                            <span>Tel:</span>
                            <button
                              type="button"
                              onClick={() =>
                                void copyValue(
                                  telFormatted.replace(/\D/g, ""),
                                  telKey
                                )
                              }
                              title="Clique para copiar o telefone (apenas números)"
                              className="text-[var(--text-primary)] hover:text-[var(--brand-text)] hover:underline"
                            >
                              {telFormatted}
                            </button>
                            {waUrl ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Abrir conversa no WhatsApp"
                                aria-label={`Abrir WhatsApp de ${item.cliente_nome}`}
                                className="inline-flex items-center text-emerald-500 transition hover:text-emerald-400"
                              >
                                <IconWhatsApp className="h-3.5 w-3.5" />
                              </a>
                            ) : null}
                            {copiedKey === telKey ? (
                              <span
                                role="status"
                                className="pointer-events-none absolute -top-7 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-md"
                              >
                                Copiado!
                              </span>
                            ) : null}
                          </span>
                        ) : null}
                        {item.cliente_indicador_nome ? (
                          <span>Ind.: {item.cliente_indicador_nome}</span>
                        ) : null}
                        {item.possui_representante && item.representante_nome ? (
                          <span>
                            {getRepresentanteTipoLabel(item.representante_tipo)}:{" "}
                            <strong className="text-[var(--text-primary)]">
                              {item.representante_nome}
                            </strong>
                          </span>
                        ) : null}
                        <span>
                          {getMesaLabel(item.mesa_destino)} · Atendente:{" "}
                          <strong className="text-[var(--text-primary)]">
                            {item.atendente_nome ?? "-"}
                          </strong>
                          {item.atendente_cargo
                            ? ` (${item.atendente_cargo})`
                            : ""}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <LiveTimer
                        sinceIso={startIso}
                        clockOffsetMs={clockOffsetMs}
                        prefix="Duracao: "
                        mode="duration"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onOpenClientDrawer(item.cliente_id, "mensagens")
                        }
                        title="Abrir atualizacoes, arquivos e ficha do cliente"
                        className={`relative rounded-lg border p-1.5 transition ${
                          hasObs
                            ? "border-[var(--brand-primary)]/50 bg-[var(--brand-soft)] text-[var(--brand-text)] hover:bg-[var(--brand-primary)] hover:text-white"
                            : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-text)]"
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
                        title="Abrir registros, ficha e cofre do cliente"
                        onClick={() =>
                          onOpenClientDrawer(item.cliente_id, "ficha")
                        }
                      >
                        <IconLock className="h-3.5 w-3.5" />
                        Registros
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={returningId === item.id}
                        title="Devolver cliente para a fila de espera"
                        onClick={() => void handleVoltarParaFila(item)}
                      >
                        <IconRotateCcw className="h-3.5 w-3.5" />
                        {returningId === item.id
                          ? "Devolvendo..."
                          : "Voltar para a fila"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          setFinishTarget(item);
                          setEtapaDesfecho("");
                          setGovbrSituacaoFinish(
                            item.govbr_situacao ?? "nao_informado"
                          );
                          setGovbrObservacaoFinish(item.govbr_observacao ?? "");
                          setResumo("");
                          setEncaminharMesa("");
                          setSenhaGovFinish("");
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
                const idade = calculateAgeFromIsoDate(
                  item.cliente_data_nascimento
                );
                const hasObs = Boolean(item.observacao_recepcao?.trim());
                const isRedirectOpen = redirectOpenId === item.id;
                const sens = sensiveisMap?.[item.cliente_id];
                const cpfDisplay = sens?.cpf ?? item.cliente_cpf_mascarado;
                const nomeKey = `ag:${item.id}:nome`;
                const cpfKey = `ag:${item.id}:cpf`;
                const govKey = `ag:${item.id}:gov`;
                const telKey = `ag:${item.id}:tel`;
                const telFormatted = item.cliente_telefone
                  ? formatPhoneInput(item.cliente_telefone)
                  : null;
                const waUrl = buildWhatsAppUrl(item.cliente_telefone);
                const nivelPrio = getPrioridadeNivel(item.prioridades);
                const ultimaEtapaMeta = getEtapaDesfechoMeta(
                  item.ultima_etapa_cliente
                );

                return (
                  <div
                    key={item.id}
                    className={`px-4 py-3 ${
                      nivelPrio === "urgente"
                        ? "border-l-4 border-l-red-500"
                        : nivelPrio === "preferencial"
                          ? "border-l-4 border-l-amber-500"
                          : ""
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                      <div className="min-w-[260px] flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-[var(--text-muted)]">
                            #{idx + 1}
                          </span>
                          <span className="relative inline-block">
                            <button
                              type="button"
                              onClick={() =>
                                void copyValue(item.cliente_nome, nomeKey)
                              }
                              title="Clique para copiar o nome"
                              className="text-left font-semibold text-[var(--text-primary)] transition hover:text-[var(--brand-text)]"
                            >
                              {item.cliente_nome}
                            </button>
                            {copiedKey === nomeKey ? (
                              <span
                                role="status"
                                className="pointer-events-none absolute -top-7 left-0 z-30 whitespace-nowrap rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-md"
                              >
                                Copiado!
                              </span>
                            ) : null}
                          </span>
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
                          {item.cliente_contrato_assinado ? (
                            <Badge tone="success">Contrato</Badge>
                          ) : null}
                          {item.cliente_procuracao_assinada ? (
                            <Badge tone="success">Procuracao</Badge>
                          ) : null}
                          {item.atendente_alvo_nome ? (
                            <Badge tone="warning">
                              Alvo: {item.atendente_alvo_nome}
                              {item.atendente_alvo_cargo
                                ? ` (${item.atendente_alvo_cargo})`
                                : ""}
                            </Badge>
                          ) : null}
                          {(item.prioridades ?? []).slice(0, 2).map((p) => (
                            <Badge
                              key={p}
                              tone={
                                nivelPrio === "urgente" ? "danger" : "warning"
                              }
                            >
                              {getPrioridadeLabel(p)}
                            </Badge>
                          ))}
                          {ultimaEtapaMeta ? (
                            <Badge tone={ultimaEtapaMeta.tone}>
                              Última etapa: {ultimaEtapaMeta.shortLabel}
                            </Badge>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                          <span className="relative inline-flex items-center gap-1">
                            <span>CPF:</span>
                            {sens?.cpf ? (
                              <button
                                type="button"
                                onClick={() => void copyValue(sens.cpf, cpfKey)}
                                title="Clique para copiar o CPF"
                                className="font-mono text-[var(--text-primary)] hover:text-[var(--brand-text)] hover:underline"
                              >
                                {cpfDisplay}
                              </button>
                            ) : (
                              <span className="font-mono text-[var(--text-primary)]">
                                {cpfDisplay}
                              </span>
                            )}
                            {copiedKey === cpfKey ? (
                              <span
                                role="status"
                                className="pointer-events-none absolute -top-7 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-md"
                              >
                                Copiado!
                              </span>
                            ) : null}
                          </span>

                          <span className="relative inline-flex items-center gap-1">
                            <span>Gov.br:</span>
                            {mfaVerified ? (
                              sens?.pode_ver_senha_gov ? (
                                sens.senha_gov ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void copyValue(sens.senha_gov!, govKey)
                                      }
                                      title="Clique para copiar a senha Gov.br"
                                      className="font-mono text-[var(--text-primary)] hover:text-[var(--brand-text)] hover:underline"
                                    >
                                      {sens.senha_gov}
                                    </button>
                                    {copiedKey === govKey ? (
                                      <span
                                        role="status"
                                        className="pointer-events-none absolute -top-7 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-md"
                                      >
                                        Copiado!
                                      </span>
                                    ) : null}
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenClientDrawer(
                                        item.cliente_id,
                                        "ficha"
                                      )
                                    }
                                    className="text-[var(--brand-text)] hover:underline"
                                  >
                                    {item.govbr_situacao &&
                                    item.govbr_situacao !== "nao_informado" &&
                                    item.govbr_situacao !== "senha_informada"
                                      ? getGovBrSituacaoLabel(
                                          item.govbr_situacao
                                        )
                                      : "+ Cadastrar"}
                                  </button>
                                )
                              ) : (
                                <span>Restrito</span>
                              )
                            ) : (
                              <span>••••••••</span>
                            )}
                          </span>

                          {telFormatted ? (
                            <span className="relative inline-flex items-center gap-1">
                              <span>Tel:</span>
                              <button
                                type="button"
                                onClick={() =>
                                  void copyValue(
                                    telFormatted.replace(/\D/g, ""),
                                    telKey
                                  )
                                }
                                title="Clique para copiar o telefone (apenas números)"
                                className="text-[var(--text-primary)] hover:text-[var(--brand-text)] hover:underline"
                              >
                                {telFormatted}
                              </button>
                              {waUrl ? (
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Abrir conversa no WhatsApp"
                                  aria-label={`Abrir WhatsApp de ${item.cliente_nome}`}
                                  className="inline-flex items-center text-emerald-500 transition hover:text-emerald-400"
                                >
                                  <IconWhatsApp className="h-3.5 w-3.5" />
                                </a>
                              ) : null}
                              {copiedKey === telKey ? (
                                <span
                                  role="status"
                                  className="pointer-events-none absolute -top-7 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-md"
                                >
                                  Copiado!
                                </span>
                              ) : null}
                            </span>
                          ) : null}
                          {item.cliente_indicador_nome ? (
                            <span>Ind.: {item.cliente_indicador_nome}</span>
                          ) : null}
                          {item.possui_representante &&
                          item.representante_nome ? (
                            <span>
                              {getRepresentanteTipoLabel(
                                item.representante_tipo
                              )}
                              :{" "}
                              <strong className="text-[var(--text-primary)]">
                                {item.representante_nome}
                              </strong>
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <LiveTimer
                          sinceIso={item.chegou_em}
                          clockOffsetMs={clockOffsetMs}
                          prefix="Espera: "
                          mode="wait"
                        />

                        <button
                          type="button"
                          onClick={() =>
                            onOpenClientDrawer(item.cliente_id, "mensagens")
                          }
                          title="Abrir atualizacoes, arquivos e ficha do cliente"
                          className={`relative rounded-lg border p-1.5 transition ${
                            hasObs
                              ? "border-[var(--brand-primary)]/50 bg-[var(--brand-soft)] text-[var(--brand-text)] hover:bg-[var(--brand-primary)] hover:text-white"
                              : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-text)]"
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
                            setPullOpenId(null);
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
                          onClick={() => {
                            setRedirectOpenId(null);
                            if (pullOpenId === item.id) {
                              setPullOpenId(null);
                            } else {
                              setPullOpenId(item.id);
                              setPullAtendenteId(item.atendente_alvo_id ?? "");
                            }
                          }}
                        >
                          {pullingId === item.id
                            ? "Iniciando..."
                            : "Iniciar atendimento"}
                        </Button>
                      </div>
                    </div>

                    {/* Painel rapido: escolher quem iniciara o atendimento (eu mesmo ou outro colaborador) */}
                    {pullOpenId === item.id ? (
                      <div className="mt-3 flex flex-wrap items-end gap-3 rounded-lg border border-[var(--brand-primary)]/40 bg-[var(--brand-soft)]/30 p-3">
                        <div className="min-w-[240px] flex-1">
                          <FieldLabel>
                            Quem vai realizar este atendimento?
                          </FieldLabel>
                          <Select
                            value={pullAtendenteId}
                            onChange={(e) => setPullAtendenteId(e.target.value)}
                            className="mt-1 text-xs"
                          >
                            <option value="">
                              Eu mesmo (puxar para minha mesa)
                            </option>
                            {atendentes.map((at) => (
                              <option key={at.id} value={at.id}>
                                {at.nome_completo}
                                {at.cargo_nome ? ` — ${at.cargo_nome}` : ""}
                                {at.mesa_padrao
                                  ? ` (${getMesaLabel(at.mesa_padrao)})`
                                  : ""}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={pullingId === item.id}
                            onClick={() =>
                              void handlePuxar(item, pullAtendenteId || null)
                            }
                          >
                            {pullingId === item.id
                              ? "Iniciando..."
                              : "Confirmar início"}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => setPullOpenId(null)}
                          >
                            Cancelar
                          </Button>
                        </div>
                      </div>
                    ) : null}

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
                          <Badge tone="success">Concluído</Badge>
                          {item.etapa_desfecho ? (
                            <Badge
                              tone={
                                getEtapaDesfechoMeta(item.etapa_desfecho)
                                  ?.tone ?? "neutral"
                              }
                            >
                              {getEtapaDesfechoMeta(item.etapa_desfecho)
                                ?.shortLabel ?? item.etapa_desfecho}
                            </Badge>
                          ) : null}
                          {item.cliente_contrato_assinado ? (
                            <Badge tone="success">Contrato</Badge>
                          ) : null}
                          {item.cliente_procuracao_assinada ? (
                            <Badge tone="success">Procuração</Badge>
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
                          onClick={() =>
                            onOpenClientDrawer(item.cliente_id, "mensagens")
                          }
                          title="Abrir atualizacoes e ficha do cliente"
                          className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-text)]"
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
                <FieldLabel htmlFor="finish-etapa">
                  Etapa onde o atendimento parou *
                </FieldLabel>
                <Select
                  id="finish-etapa"
                  required
                  value={etapaDesfecho}
                  onChange={(e) =>
                    setEtapaDesfecho(e.target.value as EtapaDesfecho | "")
                  }
                  className="mt-1"
                >
                  <option value="">Selecione a etapa / desfecho...</option>
                  {ETAPAS_DESFECHO.map((etapa) => (
                    <option key={etapa.value} value={etapa.value}>
                      {etapa.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <FieldLabel>
                  Benefício(s) avaliado(s) para o cliente (selecione 1 ou mais)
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

              <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)]/30 p-3">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Meu INSS / Gov.br (situação, observação e cofre)
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <FieldLabel htmlFor="finish-gov-sit">
                      Situação do acesso
                    </FieldLabel>
                    <Select
                      id="finish-gov-sit"
                      value={govbrSituacaoFinish}
                      onChange={(e) =>
                        setGovbrSituacaoFinish(e.target.value as GovBrSituacao)
                      }
                      className="mt-1 text-xs"
                    >
                      {GOVBR_SITUACOES.map((sit) => (
                        <option key={sit.value} value={sit.value}>
                          {sit.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <FieldLabel htmlFor="finish-gov-obs">
                      Observação de acesso
                    </FieldLabel>
                    <Input
                      id="finish-gov-obs"
                      value={govbrObservacaoFinish}
                      onChange={(e) => setGovbrObservacaoFinish(e.target.value)}
                      placeholder="Ex: SMS no celular da filha"
                      className="mt-1 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <FieldLabel htmlFor="finish-gov-senha">
                    Registrar / atualizar Senha Gov.br no cofre (opcional —
                    requer MFA)
                  </FieldLabel>
                  <Input
                    id="finish-gov-senha"
                    type="password"
                    autoComplete="new-password"
                    value={senhaGovFinish}
                    onChange={(e) => setSenhaGovFinish(e.target.value)}
                    placeholder="Deixe em branco para não alterar..."
                    className="mt-1"
                  />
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
