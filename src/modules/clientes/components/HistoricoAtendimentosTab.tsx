"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import {
  ETAPAS_DESFECHO,
  formatDurationMs,
  getEtapaDesfechoMeta,
  getMesaLabel,
  getPrioridadeLabel,
  getPrioridadeNivel,
  getRepresentanteTipoLabel,
  MESAS_ATENDIMENTO,
  type EtapaDesfecho,
  type MesaAtendimento,
} from "@/shared/previdenciario";
import { IconMessageSquare } from "@/shared/ui/icons";
import { Alert, Badge, Button, Card, Input, Select } from "@/shared/ui/primitives";
import type { AtendimentoHistoricoDTO } from "@/modules/atendimentos/repository";
import type { AtendenteAtivoDTO } from "@/modules/cargos/repository";
import type { DrawerTab } from "@/modules/clientes/components/ClientDossierDrawer";

interface HistoricoAtendimentosTabProps {
  atendentes: AtendenteAtivoDTO[];
  onOpenClientDrawer: (clienteId: string, tab?: DrawerTab) => void;
}

export function HistoricoAtendimentosTab({
  atendentes,
  onOpenClientDrawer,
}: HistoricoAtendimentosTabProps) {
  const [items, setItems] = useState<AtendimentoHistoricoDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [appliedQ, setAppliedQ] = useState("");
  const [mesa, setMesa] = useState<MesaAtendimento | "">("");
  const [etapa, setEtapa] = useState<EtapaDesfecho | "">("");
  const [atendenteId, setAtendenteId] = useState<string>("");
  const [periodo, setPeriodo] = useState<"hoje" | "7dias" | "30dias" | "todos">(
    "7dias"
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const qs = new URLSearchParams({ periodo, limit: "150" });
    if (appliedQ.trim()) qs.set("q", appliedQ.trim());
    if (mesa) qs.set("mesa", mesa);
    if (etapa) qs.set("etapa", etapa);
    if (atendenteId) qs.set("atendente_id", atendenteId);

    void fetchJsonSafe<{
      atendimentos?: AtendimentoHistoricoDTO[];
      error?: string;
    }>(`/api/atendimentos/historico?${qs.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    }).then((res) => {
      if (!active || controller.signal.aborted) return;
      if (!res.ok) {
        setError(
          res.data?.error ?? "Falha ao carregar histórico de atendimentos."
        );
        setItems([]);
      } else {
        setError(null);
        setItems(res.data?.atendimentos ?? []);
      }
      setLoading(false);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [appliedQ, atendenteId, etapa, mesa, periodo]);

  function handleSubmitSearch(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setAppliedQ(q);
  }

  const metricas = useMemo(() => {
    const waits = items
      .filter((a) => a.iniciou_atendimento_em)
      .map(
        (a) =>
          Date.parse(a.iniciou_atendimento_em as string) -
          Date.parse(a.chegou_em)
      )
      .filter((ms) => Number.isFinite(ms) && ms >= 0);

    const durations = items
      .filter((a) => a.iniciou_atendimento_em && a.finalizou_atendimento_em)
      .map(
        (a) =>
          Date.parse(a.finalizou_atendimento_em as string) -
          Date.parse(a.iniciou_atendimento_em as string)
      )
      .filter((ms) => Number.isFinite(ms) && ms >= 0);

    return {
      total: items.length,
      avgWaitMs:
        waits.length > 0
          ? Math.round(waits.reduce((s, v) => s + v, 0) / waits.length)
          : null,
      avgDurMs:
        durations.length > 0
          ? Math.round(durations.reduce((s, v) => s + v, 0) / durations.length)
          : null,
    };
  }, [items]);

  return (
    <div className="space-y-5">
      {/* 3 Cards de resumo dinamicos conforme filtro */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Total de Atendimentos
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-[var(--text-primary)]">
            {metricas.total}
          </p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Tempo Médio de Espera
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-amber-500">
            {metricas.avgWaitMs !== null
              ? formatDurationMs(metricas.avgWaitMs)
              : "—"}
          </p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Duração Média do Atendimento
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-emerald-500">
            {metricas.avgDurMs !== null
              ? formatDurationMs(metricas.avgDurMs)
              : "—"}
          </p>
        </Card>
      </div>

      {/* Filtros do historico */}
      <Card className="space-y-3 p-4">
        <form
          onSubmit={handleSubmitSearch}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por cliente, CPF, representante, indicador, responsável ou anotações..."
            className="flex-1"
          />
          <Button type="submit" variant="secondary">
            Filtrar
          </Button>
        </form>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select
            value={periodo}
            onChange={(e) =>
              setPeriodo(e.target.value as typeof periodo)
            }
            className="text-xs"
          >
            <option value="hoje">Somente Hoje</option>
            <option value="7dias">Últimos 7 dias</option>
            <option value="30dias">Últimos 30 dias</option>
            <option value="todos">Todo o período</option>
          </Select>

          <Select
            value={mesa}
            onChange={(e) => setMesa(e.target.value as MesaAtendimento | "")}
            className="text-xs"
          >
            <option value="">Todos os setores</option>
            {MESAS_ATENDIMENTO.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>

          <Select
            value={etapa}
            onChange={(e) => setEtapa(e.target.value as EtapaDesfecho | "")}
            className="text-xs"
          >
            <option value="">Todas as etapas</option>
            {ETAPAS_DESFECHO.map((et) => (
              <option key={et.value} value={et.value}>
                {et.shortLabel}
              </option>
            ))}
          </Select>

          <Select
            value={atendenteId}
            onChange={(e) => setAtendenteId(e.target.value)}
            className="text-xs"
          >
            <option value="">Todos os responsáveis</option>
            {atendentes.map((at) => (
              <option key={at.id} value={at.id}>
                {at.nome_completo}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}

      <Card className="overflow-hidden">
        {loading ? (
          <p className="p-6 text-sm text-[var(--text-muted)]">
            Carregando histórico de atendimentos...
          </p>
        ) : items.length === 0 ? (
          <p className="p-8 text-center text-sm text-[var(--text-muted)]">
            Nenhum atendimento encontrado para os filtros selecionados.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] divide-y divide-[var(--border-subtle)] text-left text-xs">
              <thead className="bg-[var(--surface-muted)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3">Data / Chegada</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Setor</th>
                  <th className="px-4 py-3">Etapa / Status</th>
                  <th className="px-4 py-3">Responsável</th>
                  <th className="px-4 py-3">Indicador</th>
                  <th className="px-4 py-3">Espera / Duração</th>
                  <th className="px-4 py-3 text-center">Registros</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] [&_td]:align-middle">
                {items.map((item) => {
                  const waitMs = item.iniciou_atendimento_em
                    ? Date.parse(item.iniciou_atendimento_em) -
                      Date.parse(item.chegou_em)
                    : null;
                  const durMs =
                    item.iniciou_atendimento_em && item.finalizou_atendimento_em
                      ? Date.parse(item.finalizou_atendimento_em) -
                        Date.parse(item.iniciou_atendimento_em)
                      : null;
                  const etapaMeta = getEtapaDesfechoMeta(item.etapa_desfecho);
                  const nivelPrio = getPrioridadeNivel(item.prioridades);

                  return (
                    <tr
                      key={item.id}
                      className="transition hover:bg-[var(--surface-muted)]/50"
                    >
                      <td className="whitespace-nowrap px-4 py-3 text-[var(--text-secondary)]">
                        <p className="font-medium text-[var(--text-primary)]">
                          {new Date(item.chegou_em).toLocaleDateString("pt-BR")}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {new Date(item.chegou_em).toLocaleTimeString("pt-BR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {item.finalizou_atendimento_em
                            ? ` até ${new Date(
                                item.finalizou_atendimento_em
                              ).toLocaleTimeString("pt-BR", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}`
                            : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[var(--text-primary)]">
                          {item.cliente_nome}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {item.cliente_cpf_mascarado}
                          {item.representante_nome
                            ? ` · ${getRepresentanteTipoLabel(item.representante_tipo)}: ${item.representante_nome}`
                            : ""}
                        </p>
                        {(item.prioridades ?? []).length > 0 ? (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.prioridades.slice(0, 2).map((p) => (
                              <Badge
                                key={p}
                                tone={
                                  nivelPrio === "urgente" ? "danger" : "warning"
                                }
                              >
                                {getPrioridadeLabel(p)}
                              </Badge>
                            ))}
                          </div>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-[var(--text-secondary)]">
                        {getMesaLabel(item.mesa_destino)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          {etapaMeta ? (
                            <Badge tone={etapaMeta.tone}>
                              {etapaMeta.shortLabel}
                            </Badge>
                          ) : (
                            <Badge
                              tone={
                                item.status === "atendido"
                                  ? "success"
                                  : item.status === "cancelado"
                                    ? "danger"
                                    : "neutral"
                              }
                            >
                              {item.status === "atendido"
                                ? "Atendido"
                                : item.status === "cancelado"
                                  ? "Cancelado"
                                  : item.status === "em_atendimento"
                                    ? "Em andamento"
                                    : "Aguardando"}
                            </Badge>
                          )}
                        </div>
                        {item.resumo_atendimento ? (
                          <p
                            className="mt-1 max-w-[220px] truncate text-[11px] text-[var(--text-muted)]"
                            title={item.resumo_atendimento}
                          >
                            {item.resumo_atendimento}
                          </p>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-[var(--text-secondary)]">
                        {item.atendente_nome ?? "—"}
                      </td>
                      <td className="max-w-[130px] truncate px-4 py-3 text-[var(--text-secondary)]">
                        {item.cliente_indicador_nome ?? "Direto no escritório"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-[var(--text-secondary)]">
                        <span>
                          {waitMs !== null ? formatDurationMs(waitMs) : "—"}
                        </span>
                        <span className="mx-1 text-[var(--text-muted)]">/</span>
                        <span>
                          {durMs !== null ? formatDurationMs(durMs) : "—"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenClientDrawer(item.cliente_id, "mensagens")
                          }
                          title={`Abrir registros de ${item.cliente_nome}`}
                          className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-text)]"
                        >
                          <IconMessageSquare className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
