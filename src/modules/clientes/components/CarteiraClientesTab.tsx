"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import {
  BENEFICIOS_PREVIDENCIARIOS,
  buildWhatsAppUrl,
  ETAPAS_DESFECHO,
  formatPhoneInput,
  getBeneficioShortLabel,
  getEtapaDesfechoMeta,
  getGovBrSituacaoLabel,
  getRepresentanteTipoLabel,
} from "@/shared/previdenciario";
import { IconCopy, IconWhatsApp } from "@/shared/ui/icons";
import { Alert, Badge, Button, Card, Input } from "@/shared/ui/primitives";
import type { CarteiraClienteDTO } from "@/modules/clientes/repository";
import type { IndicadorDTO } from "@/modules/indicadores/repository";
import type { DrawerTab } from "@/modules/clientes/components/ClientDossierDrawer";

interface CarteiraClientesTabProps {
  refreshKey: number;
  indicadores: IndicadorDTO[];
  onOpenClientDrawer: (clienteId: string, tab?: DrawerTab) => void;
}

export function CarteiraClientesTab({
  refreshKey,
  indicadores,
  onOpenClientDrawer,
}: CarteiraClientesTabProps) {
  const [clientes, setClientes] = useState<CarteiraClienteDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [appliedQ, setAppliedQ] = useState("");
  const [beneficioFiltro, setBeneficioFiltro] = useState<string>("");
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const [contratoFiltro, setContratoFiltro] = useState<
    "qualquer" | "assinado" | "pendente"
  >("qualquer");
  const [procuracaoFiltro, setProcuracaoFiltro] = useState<
    "qualquer" | "assinada" | "pendente"
  >("qualquer");
  const [govFiltro, setGovFiltro] = useState<
    "qualquer" | "cadastrada" | "sem_senha"
  >("qualquer");
  const [indicadorFiltro, setIndicadorFiltro] = useState<string>("");
  const [etapaFiltro, setEtapaFiltro] = useState<string>("");
  const [ordenacao, setOrdenacao] = useState<
    "recentes" | "nome_asc" | "mais_msgs"
  >("recentes");
  const [copiedResumoInd, setCopiedResumoInd] = useState(false);

  // Feedback de copia em 1 clique (chave: `${clienteId}:${campo}`)
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  async function copyCell(value: string, key: string) {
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

  // Dados sensiveis em lote na tabela (somente quando usuario tem MFA aal2)
  const [listMfaVerified, setListMfaVerified] = useState<boolean | null>(null);
  const [sensiveisMap, setSensiveisMap] = useState<
    Record<
      string,
      {
        cpf: string;
        possui_senha_gov: boolean;
        pode_ver_senha_gov: boolean;
        senha_gov: string | null;
      }
    >
  >({});

  const loadSensiveisLote = useCallback(async (ids: string[]) => {
    if (ids.length === 0) {
      setSensiveisMap({});
      return;
    }
    const res = await fetchJsonSafe<{
      mfa_verified?: boolean;
      items?: Record<
        string,
        {
          cpf: string;
          possui_senha_gov: boolean;
          pode_ver_senha_gov: boolean;
          senha_gov: string | null;
        }
      >;
    }>("/api/clientes/carteira/sensiveis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cliente_ids: ids }),
    });
    if (res.ok && res.data) {
      setListMfaVerified(Boolean(res.data.mfa_verified));
      setSensiveisMap(res.data.items ?? {});
    }
  }, []);

  // Busca instantanea client-side (0ms) + busca no servidor apenas no submit ou CPF exato nao carregado
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const qs = new URLSearchParams();
    if (appliedQ.trim()) qs.set("q", appliedQ.trim());
    if (beneficioFiltro) qs.set("beneficio", beneficioFiltro);

    void fetchJsonSafe<{
      clientes?: CarteiraClienteDTO[];
      error?: string;
    }>(`/api/clientes/carteira?${qs.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    }).then((res) => {
      if (!active || controller.signal.aborted) return;
      if (!res.ok) {
        setError(res.data?.error ?? "Falha ao carregar base de clientes.");
        setClientes([]);
      } else {
        setError(null);
        const list = res.data?.clientes ?? [];
        setClientes(list);
        void loadSensiveisLote(list.map((c) => c.id));
      }
      setLoading(false);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [appliedQ, beneficioFiltro, refreshKey, loadSensiveisLote]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setAppliedQ(q);
  }

  const qNormalized = q.trim().toLocaleLowerCase("pt-BR");
  const qDigits = q.replace(/\D/g, "");

  const clientesFiltrados = clientes
    .filter((cl) => {
      if (qNormalized) {
        const nomeMatch = cl.nome_completo
          .toLocaleLowerCase("pt-BR")
          .includes(qNormalized);
        const repMatch = (cl.representante_nome ?? "")
          .toLocaleLowerCase("pt-BR")
          .includes(qNormalized);
        const indMatch = (cl.indicador_nome ?? cl.indicador_avulso ?? "")
          .toLocaleLowerCase("pt-BR")
          .includes(qNormalized);
        const cpfFull = sensiveisMap[cl.id]?.cpf ?? "";
        const cpfDigits = cpfFull.replace(/\D/g, "");
        const telDigits = (cl.telefone ?? "").replace(/\D/g, "");
        const cpfMatch =
          qDigits.length > 0 &&
          (cpfDigits.includes(qDigits) ||
            cl.cpf_mascarado.includes(qNormalized) ||
            (cl.representante_cpf_mascarado ?? "").includes(qNormalized));
        const telMatch = qDigits.length >= 3 && telDigits.includes(qDigits);
        if (!nomeMatch && !repMatch && !indMatch && !cpfMatch && !telMatch)
          return false;
      }
      if (contratoFiltro === "assinado" && !cl.contrato_assinado) return false;
      if (contratoFiltro === "pendente" && cl.contrato_assinado) return false;
      if (procuracaoFiltro === "assinada" && !cl.procuracao_assinada)
        return false;
      if (procuracaoFiltro === "pendente" && cl.procuracao_assinada)
        return false;
      if (govFiltro === "cadastrada" && !cl.possui_senha_gov) return false;
      if (govFiltro === "sem_senha" && cl.possui_senha_gov) return false;
      if (indicadorFiltro === "__direto__") {
        if (cl.indicador_id || cl.indicador_avulso) return false;
      } else if (indicadorFiltro.startsWith("id:")) {
        if (cl.indicador_id !== indicadorFiltro.slice(3)) return false;
      } else if (indicadorFiltro.startsWith("avulso:")) {
        if (
          (cl.indicador_avulso ?? "").toLocaleLowerCase("pt-BR") !==
          indicadorFiltro.slice(7).toLocaleLowerCase("pt-BR")
        ) {
          return false;
        }
      }
      if (etapaFiltro) {
        if (etapaFiltro === "__sem_etapa__") {
          if (cl.ultima_etapa_desfecho) return false;
        } else if (cl.ultima_etapa_desfecho !== etapaFiltro) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => {
      if (ordenacao === "nome_asc") {
        return a.nome_completo.localeCompare(b.nome_completo, "pt-BR");
      }
      if (ordenacao === "mais_msgs") {
        return b.total_mensagens - a.total_mensagens;
      }
      return 0;
    });

  const activeFilterChips: Array<{
    key: string;
    label: string;
    onClear: () => void;
  }> = [];
  if (beneficioFiltro) {
    activeFilterChips.push({
      key: "beneficio",
      label: `Benefício: ${getBeneficioShortLabel(beneficioFiltro)}`,
      onClear: () => {
        setLoading(true);
        setBeneficioFiltro("");
      },
    });
  }
  if (contratoFiltro !== "qualquer") {
    activeFilterChips.push({
      key: "contrato",
      label:
        contratoFiltro === "assinado"
          ? "Contrato: Assinado"
          : "Contrato: Pendente",
      onClear: () => setContratoFiltro("qualquer"),
    });
  }
  if (procuracaoFiltro !== "qualquer") {
    activeFilterChips.push({
      key: "procuracao",
      label:
        procuracaoFiltro === "assinada"
          ? "Procuração: Assinada"
          : "Procuração: Pendente",
      onClear: () => setProcuracaoFiltro("qualquer"),
    });
  }
  if (govFiltro !== "qualquer") {
    activeFilterChips.push({
      key: "gov",
      label:
        govFiltro === "cadastrada" ? "Gov.br: Cadastrada" : "Gov.br: Sem senha",
      onClear: () => setGovFiltro("qualquer"),
    });
  }
  const indicadoresAvulsos = Array.from(
    new Set(
      clientes
        .map((c) => c.indicador_avulso?.trim())
        .filter((v): v is string => Boolean(v))
    )
  ).sort((a, b) => a.localeCompare(b, "pt-BR"));

  function getIndicadorFiltroLabel(val: string): string {
    if (val === "__direto__") return "Direto no escritório";
    if (val.startsWith("id:")) {
      const found = indicadores.find((i) => i.id === val.slice(3));
      return found?.nome ?? "Indicador";
    }
    if (val.startsWith("avulso:")) {
      return `${val.slice(7)} (Avulso)`;
    }
    return val;
  }

  async function handleCopiarResumoCarteiraIndicador() {
    const label = getIndicadorFiltroLabel(indicadorFiltro);
    const fechados = clientesFiltrados.filter(
      (c) => c.contrato_assinado
    ).length;
    const linhas = [
      `Resumo da Carteira — ${label}`,
      `Total de clientes: ${clientesFiltrados.length} (${fechados} com contrato assinado)`,
      ...clientesFiltrados.map((c, idx) => {
        const primeiroNome =
          c.nome_completo.trim().split(/\s+/).slice(0, 2).join(" ") ||
          "Cliente";
        const etapa = getEtapaDesfechoMeta(c.ultima_etapa_desfecho)?.shortLabel;
        const status = c.contrato_assinado
          ? "Contrato assinado"
          : etapa ?? "Em acompanhamento";
        return `${idx + 1}. ${primeiroNome} — ${status}`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(linhas.join("\n"));
      setCopiedResumoInd(true);
      setTimeout(() => setCopiedResumoInd(false), 1800);
    } catch {
      // Clipboard indisponivel
    }
  }

  if (indicadorFiltro) {
    activeFilterChips.push({
      key: "indicador",
      label: `Indicador: ${getIndicadorFiltroLabel(indicadorFiltro)}`,
      onClear: () => setIndicadorFiltro(""),
    });
  }
  if (etapaFiltro) {
    const etapaLabel =
      etapaFiltro === "__sem_etapa__"
        ? "Sem etapa registrada"
        : (getEtapaDesfechoMeta(etapaFiltro)?.shortLabel ?? etapaFiltro);
    activeFilterChips.push({
      key: "etapa",
      label: `Etapa: ${etapaLabel}`,
      onClear: () => setEtapaFiltro(""),
    });
  }
  if (ordenacao !== "recentes") {
    activeFilterChips.push({
      key: "ordem",
      label:
        ordenacao === "nome_asc"
          ? "Ordem: Nome (A–Z)"
          : "Ordem: Mais registros",
      onClear: () => setOrdenacao("recentes"),
    });
  }

  const activeCount = activeFilterChips.length;
  const hasAnyFilter =
    q.trim() !== "" || appliedQ.trim() !== "" || activeCount > 0;

  function clearAllFilters() {
    if (beneficioFiltro !== "" || appliedQ.trim() !== "") {
      setLoading(true);
    }
    setQ("");
    setAppliedQ("");
    setBeneficioFiltro("");
    setContratoFiltro("qualquer");
    setProcuracaoFiltro("qualquer");
    setGovFiltro("qualquer");
    setIndicadorFiltro("");
    setEtapaFiltro("");
    setOrdenacao("recentes");
  }

  return (
    <div className="space-y-5">
      {/* Busca + Painel de Filtros Configuraveis */}
      <Card className="space-y-3 p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-1 flex-col gap-2 sm:flex-row"
          >
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar por nome, CPF, telefone, representante ou indicador..."
              className="flex-1"
            />
            <Button type="submit" variant="secondary">
              Buscar
            </Button>
          </form>

          <button
            type="button"
            onClick={() => setFilterPanelOpen((prev) => !prev)}
            aria-expanded={filterPanelOpen}
            className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition ${
              filterPanelOpen || activeCount > 0
                ? "border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--brand-text)]"
                : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            }`}
          >
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.75}
              className="h-4 w-4"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3 5h14M6 10h8M8.5 15h3"
              />
            </svg>
            <span>Filtros</span>
            {activeCount > 0 ? (
              <span className="inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-[var(--brand-primary)] px-1 text-[10px] font-bold text-white tabular-nums">
                {activeCount}
              </span>
            ) : null}
          </button>
        </div>

        {/* Painel configuravel estilo YouTube/Linear */}
        {filterPanelOpen ? (
          <div className="grid gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)]/40 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Benefício
              </p>
              <select
                value={beneficioFiltro}
                onChange={(e) => {
                  setLoading(true);
                  setBeneficioFiltro(e.target.value);
                }}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none"
              >
                <option value="">Todos os benefícios</option>
                {BENEFICIOS_PREVIDENCIARIOS.map((b) => (
                  <option key={b.value} value={b.value}>
                    {b.shortLabel}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Contrato
              </p>
              <select
                value={contratoFiltro}
                onChange={(e) =>
                  setContratoFiltro(e.target.value as typeof contratoFiltro)
                }
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none"
              >
                <option value="qualquer">Qualquer</option>
                <option value="assinado">Assinado</option>
                <option value="pendente">Pendente</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Procuração
              </p>
              <select
                value={procuracaoFiltro}
                onChange={(e) =>
                  setProcuracaoFiltro(e.target.value as typeof procuracaoFiltro)
                }
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none"
              >
                <option value="qualquer">Qualquer</option>
                <option value="assinada">Assinada</option>
                <option value="pendente">Pendente</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Senha Gov.br
              </p>
              <select
                value={govFiltro}
                onChange={(e) =>
                  setGovFiltro(e.target.value as typeof govFiltro)
                }
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none"
              >
                <option value="qualquer">Qualquer</option>
                <option value="cadastrada">Cadastrada</option>
                <option value="sem_senha">Sem senha</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Indicador
              </p>
              <select
                value={indicadorFiltro}
                onChange={(e) => setIndicadorFiltro(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none"
              >
                <option value="">Todos os indicadores</option>
                <option value="__direto__">
                  Sem indicador — Direto no escritório
                </option>
                {indicadores.map((ind) => (
                  <option key={ind.id} value={`id:${ind.id}`}>
                    {ind.nome}
                    {ind.engajado ? " (Engajado)" : ""}
                  </option>
                ))}
                {indicadoresAvulsos.map((av) => (
                  <option key={av} value={`avulso:${av}`}>
                    {av} (Avulso)
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Última etapa
              </p>
              <select
                value={etapaFiltro}
                onChange={(e) => setEtapaFiltro(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none"
              >
                <option value="">Qualquer etapa</option>
                <option value="__sem_etapa__">Sem etapa registrada</option>
                {ETAPAS_DESFECHO.map((et) => (
                  <option key={et.value} value={et.value}>
                    {et.shortLabel}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Ordenar por
              </p>
              <select
                value={ordenacao}
                onChange={(e) =>
                  setOrdenacao(e.target.value as typeof ordenacao)
                }
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none"
              >
                <option value="recentes">Mais recentes</option>
                <option value="nome_asc">Nome (A–Z)</option>
                <option value="mais_msgs">Mais registros</option>
              </select>
            </div>
          </div>
        ) : null}

        {/* Barra de chips ativos + contador */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {activeFilterChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onClear}
                title="Remover filtro"
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--brand-primary)]/40 bg-[var(--brand-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--brand-text)] transition hover:border-[var(--brand-primary)]"
              >
                <span>{chip.label}</span>
                <span aria-hidden="true" className="font-bold opacity-80">
                  ×
                </span>
              </button>
            ))}
            {hasAnyFilter ? (
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline"
              >
                Limpar tudo
              </button>
            ) : null}
          </div>

          {!loading ? (
            <div className="flex flex-wrap items-center gap-2">
              {indicadorFiltro ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  title="Copia resumo da carteira sem expor CPF, telefone, CID ou senha"
                  onClick={() => void handleCopiarResumoCarteiraIndicador()}
                >
                  <IconCopy className="h-3.5 w-3.5" />
                  {copiedResumoInd
                    ? "Resumo copiado!"
                    : "Copiar resumo da carteira"}
                </Button>
              ) : null}
              <span className="text-xs text-[var(--text-muted)] tabular-nums">
                Mostrando{" "}
                <strong className="text-[var(--text-primary)]">
                  {clientesFiltrados.length}
                </strong>{" "}
                {clientesFiltrados.length === 1 ? "cliente" : "clientes"}
                {clientesFiltrados.length !== clientes.length
                  ? ` de ${clientes.length}`
                  : ""}
              </span>
            </div>
          ) : null}
        </div>
      </Card>

      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}

      {listMfaVerified === false ? (
        <Alert tone="warning" className="text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              CPF e Senha Gov.br estao ocultos na lista. Ative ou verifique o
              MFA (aal2) para exibi-los automaticamente.
            </span>
            <Link href="/mfa" className="font-semibold underline">
              Verificar MFA
            </Link>
          </div>
        </Alert>
      ) : null}

      {/* Lista Unica por Cliente */}
      <Card className="overflow-hidden">
        {loading ? (
          <p className="p-6 text-sm text-[var(--text-muted)]">
            Carregando carteira de clientes...
          </p>
        ) : clientesFiltrados.length === 0 ? (
          <p className="p-8 text-center text-sm text-[var(--text-muted)]">
            Nenhum cliente encontrado com os filtros atuais.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1060px] divide-y divide-[var(--border-subtle)] text-left text-sm">
              <thead className="bg-[var(--surface-muted)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                <tr>
                  <th className="min-w-[220px] whitespace-nowrap px-4 py-3">
                    Cliente
                  </th>
                  <th className="w-[140px] whitespace-nowrap px-4 py-3">CPF</th>
                  <th className="w-[136px] whitespace-nowrap px-4 py-3">
                    Senha Gov.br
                  </th>
                  <th className="min-w-[140px] whitespace-nowrap px-4 py-3">
                    Benefícios
                  </th>
                  <th className="w-[165px] whitespace-nowrap px-4 py-3">
                    Assinaturas
                  </th>
                  <th className="min-w-[165px] whitespace-nowrap px-4 py-3">
                    Contato
                  </th>
                  <th className="w-[130px] whitespace-nowrap px-4 py-3">
                    Indicador
                  </th>
                  <th className="w-[104px] whitespace-nowrap px-4 py-3 text-center">
                    Registros
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] [&_td]:align-middle">
                {clientesFiltrados.map((cl) => {
                  const sens = sensiveisMap[cl.id];
                  const cpfDisplay = sens?.cpf ?? cl.cpf_mascarado;
                  const canCopyCpf = Boolean(sens?.cpf);
                  const nomeKey = `${cl.id}:nome`;
                  const cpfKey = `${cl.id}:cpf`;
                  const govKey = `${cl.id}:gov`;
                  const telKey = `${cl.id}:tel`;
                  const telFormatted = cl.telefone
                    ? formatPhoneInput(cl.telefone)
                    : null;
                  const waUrl = buildWhatsAppUrl(cl.telefone);
                  const ultimaEtapaMeta = getEtapaDesfechoMeta(
                    cl.ultima_etapa_desfecho
                  );
                  return (
                    <tr
                      key={cl.id}
                      className="transition hover:bg-[var(--surface-muted)]/60"
                    >
                      <td className="px-4 py-3">
                        <div className="relative inline-block">
                          <button
                            type="button"
                            onClick={() => void copyCell(cl.nome_completo, nomeKey)}
                            title="Clique para copiar o nome"
                            className="text-left font-semibold leading-5 text-[var(--text-primary)] transition hover:text-[var(--brand-text)]"
                          >
                            {cl.nome_completo}
                          </button>
                          {copiedKey === nomeKey ? (
                            <span
                              role="status"
                              className="pointer-events-none absolute -top-7 left-0 z-30 whitespace-nowrap rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-md"
                            >
                              Copiado!
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          {cl.cid_principal ? (
                            <span className="text-[11px] text-[var(--text-muted)]">
                              CID: {cl.cid_principal}
                            </span>
                          ) : null}
                          {ultimaEtapaMeta ? (
                            <Badge tone={ultimaEtapaMeta.tone}>
                              {ultimaEtapaMeta.shortLabel}
                            </Badge>
                          ) : null}
                        </div>
                        {cl.possui_representante && cl.representante_nome ? (
                          <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                            {getRepresentanteTipoLabel(cl.representante_tipo)}:{" "}
                            {cl.representante_nome}
                          </p>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs leading-5 tabular-nums text-[var(--text-primary)]">
                        {canCopyCpf ? (
                          <span className="relative inline-block">
                            <button
                              type="button"
                              onClick={() => void copyCell(cpfDisplay, cpfKey)}
                              title="Clique para copiar o CPF"
                              className="rounded px-1 -mx-1 transition hover:bg-[var(--surface-muted)] hover:text-[var(--brand-text)]"
                            >
                              {cpfDisplay}
                            </button>
                            {copiedKey === cpfKey ? (
                              <span
                                role="status"
                                className="pointer-events-none absolute -top-7 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-md bg-emerald-600 px-2 py-0.5 font-sans text-[10px] font-semibold text-white shadow-md"
                              >
                                Copiado!
                              </span>
                            ) : null}
                          </span>
                        ) : (
                          cpfDisplay
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs leading-5 text-[var(--text-secondary)]">
                        {listMfaVerified ? (
                          sens?.pode_ver_senha_gov ? (
                            sens.senha_gov ? (
                              <span className="relative inline-block">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void copyCell(sens.senha_gov!, govKey)
                                  }
                                  title="Clique para copiar a senha Gov.br"
                                  className="rounded px-1 -mx-1 transition hover:bg-[var(--surface-muted)] hover:text-[var(--brand-text)]"
                                >
                                  {sens.senha_gov}
                                </button>
                                {copiedKey === govKey ? (
                                  <span
                                    role="status"
                                    className="pointer-events-none absolute -top-7 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-md bg-emerald-600 px-2 py-0.5 font-sans text-[10px] font-semibold text-white shadow-md"
                                  >
                                    Copiado!
                                  </span>
                                ) : null}
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenClientDrawer(cl.id, "ficha")
                                }
                                className="font-sans text-[11px] leading-5 text-[var(--brand-text)] hover:underline"
                              >
                                {cl.govbr_situacao &&
                                cl.govbr_situacao !== "nao_informado" &&
                                cl.govbr_situacao !== "senha_informada"
                                  ? getGovBrSituacaoLabel(cl.govbr_situacao)
                                  : "+ Cadastrar"}
                              </button>
                            )
                          ) : (
                            <span className="font-sans text-[11px] leading-5 text-[var(--text-muted)]">
                              Restrito
                            </span>
                          )
                        ) : cl.possui_senha_gov ? (
                          "••••••••"
                        ) : (
                          <span className="font-sans text-[11px] leading-5 text-[var(--text-muted)]">
                            —
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          {cl.beneficios.length === 0 ? (
                            <Badge tone="neutral">Não definido</Badge>
                          ) : (
                            cl.beneficios.map((b) => (
                              <Badge key={b} tone="brand">
                                {getBeneficioShortLabel(b)}
                              </Badge>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {cl.contrato_assinado || cl.procuracao_assinada ? (
                          <div className="flex flex-wrap items-center gap-1">
                            {cl.contrato_assinado ? (
                              <Badge tone="success">Contrato</Badge>
                            ) : null}
                            {cl.procuracao_assinada ? (
                              <Badge tone="success">Procuração</Badge>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-[var(--text-muted)]">
                            —
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs leading-5 text-[var(--text-secondary)]">
                        {telFormatted ? (
                          <span className="relative inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                void copyCell(
                                  telFormatted.replace(/\D/g, ""),
                                  telKey
                                )
                              }
                              title="Clique para copiar o telefone (apenas números)"
                              className="rounded px-1 -mx-1 transition hover:bg-[var(--surface-muted)] hover:text-[var(--brand-text)]"
                            >
                              {telFormatted}{" "}
                              <span className="text-[var(--text-muted)]">
                                ({cl.telefone_tipo})
                              </span>
                            </button>
                            {waUrl ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Abrir conversa no WhatsApp"
                                aria-label={`Abrir WhatsApp de ${cl.nome_completo}`}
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
                        ) : (
                          <span className="text-[var(--text-muted)]">
                            Sem telefone
                          </span>
                        )}
                      </td>
                      <td
                        className="max-w-[140px] truncate px-4 py-3 text-xs leading-5 text-[var(--text-secondary)]"
                        title={
                          cl.indicador_nome ?? cl.indicador_avulso ?? undefined
                        }
                      >
                        {cl.indicador_nome ??
                          cl.indicador_avulso ??
                          (cl.sem_indicador ? "Direto no escritório" : "-")}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          onClick={() => onOpenClientDrawer(cl.id, "mensagens")}
                          title={`Abrir registros de ${cl.nome_completo} (${cl.total_mensagens} ${
                            cl.total_mensagens === 1 ? "mensagem" : "mensagens"
                          })`}
                          aria-label={`Abrir registros de ${cl.nome_completo}, ${cl.total_mensagens} ${
                            cl.total_mensagens === 1 ? "mensagem" : "mensagens"
                          }`}
                          className="group inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)]/40 hover:bg-[var(--brand-soft)]/50 hover:text-[var(--brand-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]/30"
                        >
                          <svg
                            viewBox="0 0 20 20"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={1.75}
                            className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition group-hover:text-[var(--brand-text)]"
                            aria-hidden="true"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M3.5 5.75A2.25 2.25 0 0 1 5.75 3.5h8.5a2.25 2.25 0 0 1 2.25 2.25v6a2.25 2.25 0 0 1-2.25 2.25H8.6l-3.35 2.6a.5.5 0 0 1-.8-.4V14h-.2A2.25 2.25 0 0 1 3.5 11.75v-6Z"
                            />
                          </svg>
                          <span
                            className={`inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums leading-none ${
                              cl.total_mensagens > 0
                                ? "bg-[var(--brand-soft)] text-[var(--brand-text)]"
                                : "bg-[var(--surface-muted)] text-[var(--text-muted)]"
                            }`}
                          >
                            {cl.total_mensagens}
                          </span>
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
