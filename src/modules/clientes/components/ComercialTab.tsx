"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import {
  BENEFICIOS_CONCRETOS,
  formatDurationMs,
  getBeneficioShortLabel,
  getMesaLabel,
  MESAS_ATENDIMENTO,
  type BeneficioConcreto,
  type MesaAtendimento,
} from "@/shared/previdenciario";
import {
  RichMessageContent,
  RichMessageEditor,
} from "@/modules/clientes/components/RichMessageBox";
import {
  Alert,
  Badge,
  Button,
  Card,
  FieldLabel,
  Select,
} from "@/shared/ui/primitives";
import type { AtendimentoDiaDTO } from "@/modules/atendimentos/repository";

interface ComercialTabProps {
  atendimentos: AtendimentoDiaDTO[];
  clockOffsetMs: number;
  nowMs: number;
  onRefresh: () => Promise<void>;
}

export function ComercialTab({
  atendimentos,
  clockOffsetMs,
  nowMs,
  onRefresh,
}: ComercialTabProps) {
  const [mesaFiltro, setMesaFiltro] = useState<"todas" | MesaAtendimento>(
    "todas"
  );
  const [pullingId, setPullingId] = useState<string | null>(null);
  const [finishTarget, setFinishTarget] = useState<AtendimentoDiaDTO | null>(
    null
  );
  const [resumo, setResumo] = useState("");
  const [encaminharMesa, setEncaminharMesa] = useState<string>("");
  const [beneficiosAvaliados, setBeneficiosAvaliados] = useState<
    BeneficioConcreto[]
  >([]);
  const [finishing, setFinishing] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "warning";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!finishTarget) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setFinishTarget(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [finishTarget]);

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
          }),
        }
      );

      if (!res.ok) {
        setFeedback({
          tone: "error",
          text:
            res.data?.error ?? "Nao foi possivel finalizar o atendimento.",
        });
        return;
      }

      const encMsg = encaminharMesa
        ? ` e encaminhado para ${getMesaLabel(encaminharMesa)}`
        : "";
      setFeedback({
        tone: "success",
        text: `Atendimento de ${finishTarget.cliente_nome} finalizado${encMsg}.`,
      });
      setFinishTarget(null);
      setResumo("");
      setEncaminharMesa("");
      setBeneficiosAvaliados([]);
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

      {/* Filtro das 3 Mesas */}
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

      {/* 3 Colunas Amplas: Aguardando | Em Atendimento | Atendido Hoje */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Coluna 1: Aguardando */}
        <Card className="flex flex-col p-4">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Aguardando Atendimento
            </h3>
            <Badge tone="warning">{aguardando.length}</Badge>
          </div>

          <div className="mt-3 space-y-3">
            {aguardando.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                Fila vazia para esta selecao.
              </p>
            ) : (
              aguardando.map((item) => {
                const waitMs =
                  nowMs + clockOffsetMs - Date.parse(item.chegou_em);
                const waitMin = waitMs / 60000;
                const timerTone =
                  waitMin >= 30
                    ? "danger"
                    : waitMin >= 15
                      ? "warning"
                      : "neutral";

                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)]/40 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {item.cliente_nome}
                      </p>
                      <Badge tone={timerTone}>
                        {formatDurationMs(waitMs)}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {item.cliente_cpf_mascarado} ·{" "}
                      {getMesaLabel(item.mesa_destino)}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {item.beneficio_foco ||
                      item.cliente_beneficio_interesse ? (
                        <Badge tone="brand">
                          {getBeneficioShortLabel(
                            item.beneficio_foco ??
                              item.cliente_beneficio_interesse
                          )}
                        </Badge>
                      ) : null}
                    </div>
                    {item.observacao_recepcao ? (
                      <div className="mt-2 rounded-md bg-[var(--surface-card)] px-2.5 py-1.5">
                        <RichMessageContent content={item.observacao_recepcao} />
                      </div>
                    ) : null}
                    <div className="mt-3 flex justify-end">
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
                );
              })
            )}
          </div>
        </Card>

        {/* Coluna 2: Em Atendimento */}
        <Card className="flex flex-col p-4">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Em Atendimento
            </h3>
            <Badge tone="brand">{emAtendimento.length}</Badge>
          </div>

          <div className="mt-3 space-y-3">
            {emAtendimento.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                Nenhum cliente em atendimento agora.
              </p>
            ) : (
              emAtendimento.map((item) => {
                const startMs = item.iniciou_atendimento_em
                  ? Date.parse(item.iniciou_atendimento_em)
                  : Date.parse(item.chegou_em);
                const durMs = nowMs + clockOffsetMs - startMs;
                const isOver2h = durMs >= 2 * 60 * 60 * 1000;

                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[var(--brand-primary)]/40 bg-[var(--brand-soft)]/40 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {item.cliente_nome}
                      </p>
                      <Badge tone={isOver2h ? "danger" : "brand"}>
                        Duracao: {formatDurationMs(durMs)}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {getMesaLabel(item.mesa_destino)} · Atendente:{" "}
                      <strong className="text-[var(--text-primary)]">
                        {item.atendente_nome ?? "-"}
                      </strong>
                    </p>
                    {isOver2h ? (
                      <p className="mt-1.5 text-[11px] font-medium text-red-600 dark:text-red-400">
                        Atendimento aberto ha mais de 2h. Lembre-se de
                        finalizar.
                      </p>
                    ) : null}
                    <div className="mt-3 flex justify-end">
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
                        }}
                      >
                        Finalizar / Encaminhar
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        {/* Coluna 3: Atendido Hoje */}
        <Card className="flex flex-col p-4">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Atendido Hoje
            </h3>
            <Badge tone="success">{atendidos.length}</Badge>
          </div>

          <div className="mt-3 space-y-3">
            {atendidos.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                Nenhum atendimento finalizado hoje.
              </p>
            ) : (
              atendidos.map((item) => {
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
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)]/30 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {item.cliente_nome}
                      </p>
                      <Badge tone="success">Concluido</Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {getMesaLabel(item.mesa_destino)} ·{" "}
                      {item.atendente_nome ?? "-"}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                      Espera: {formatDurationMs(waitMs)} · Duracao:{" "}
                      {formatDurationMs(durMs)}
                    </p>
                    {item.resumo_atendimento ? (
                      <div className="mt-2 rounded-md bg-[var(--surface-card)] px-2.5 py-1.5">
                        <RichMessageContent content={item.resumo_atendimento} />
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </Card>
      </div>

      {/* Modal Finalizar / Encaminhar */}
      {finishTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="finish-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
        >
          <Card className="w-full max-w-lg p-6">
            <h3
              id="finish-dialog-title"
              className="text-base font-semibold text-[var(--text-primary)]"
            >
              Finalizar atendimento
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
                  <option value="">Nao encaminhar (encerrar visita)</option>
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
                      ? "Finalizar e encaminhar"
                      : "Finalizar atendimento"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
