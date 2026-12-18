"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import { AppShell } from "@/shared/ui/AppShell";
import { IconHistory } from "@/shared/ui/icons";
import { Alert, Badge } from "@/shared/ui/primitives";
import { RecepcaoTab } from "@/modules/clientes/components/RecepcaoTab";
import { ComercialTab } from "@/modules/clientes/components/ComercialTab";
import { CarteiraClientesTab } from "@/modules/clientes/components/CarteiraClientesTab";
import { HistoricoAtendimentosTab } from "@/modules/clientes/components/HistoricoAtendimentosTab";
import {
  ClientDossierDrawer,
  type DrawerTab,
} from "@/modules/clientes/components/ClientDossierDrawer";
import type { AtendimentoDiaDTO } from "@/modules/atendimentos/repository";
import type { IndicadorDTO } from "@/modules/indicadores/repository";
import type { AtendenteAtivoDTO } from "@/modules/cargos/repository";

type ActiveTab = "recepcao" | "comercial" | "carteira" | "historico";

export default function ClientesPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("recepcao");
  const [atendimentos, setAtendimentos] = useState<AtendimentoDiaDTO[]>([]);
  const [indicadores, setIndicadores] = useState<IndicadorDTO[]>([]);
  const [atendentes, setAtendentes] = useState<AtendenteAtivoDTO[]>([]);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sensiveisFilaMap, setSensiveisFilaMap] = useState<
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
  const [filaMfaVerified, setFilaMfaVerified] = useState<boolean>(false);

  // Drawer unificado de Dossie do Cliente (acessivel de Recepcao, Atendimento e Base)
  const [drawerState, setDrawerState] = useState<{
    clienteId: string;
    tab: DrawerTab;
  } | null>(null);
  const [carteiraRefreshKey, setCarteiraRefreshKey] = useState(0);

  const openClientDrawer = useCallback(
    (clienteId: string, tab: DrawerTab = "mensagens") => {
      setDrawerState({ clienteId, tab });
    },
    []
  );

  const loadCpfsFila = useCallback(async (items: AtendimentoDiaDTO[]) => {
    const ids = Array.from(new Set(items.map((a) => a.cliente_id)));
    if (ids.length === 0) {
      setSensiveisFilaMap({});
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
      setFilaMfaVerified(Boolean(res.data.mfa_verified));
      setSensiveisFilaMap(res.data.items ?? {});
    }
  }, []);

  const loadAtendimentos = useCallback(async () => {
    const res = await fetchJsonSafe<{
      atendimentos?: AtendimentoDiaDTO[];
      server_now?: string;
      error?: string;
    }>("/api/atendimentos", { cache: "no-store" });

    if (!res.ok) {
      setLoadError(
        res.data?.error ?? "Falha ao carregar fila de atendimentos."
      );
      return;
    }

    setLoadError(null);
    const list = res.data?.atendimentos ?? [];
    setAtendimentos(list);
    void loadCpfsFila(list);
    if (res.data?.server_now) {
      const serverTs = Date.parse(res.data.server_now);
      if (!Number.isNaN(serverTs)) {
        setClockOffsetMs(serverTs - Date.now());
      }
    }
  }, [loadCpfsFila]);

  const loadIndicadores = useCallback(async () => {
    const res = await fetchJsonSafe<{
      indicadores?: IndicadorDTO[];
      error?: string;
    }>("/api/indicadores", { cache: "no-store" });
    if (res.ok && res.data?.indicadores) {
      setIndicadores(res.data.indicadores);
    }
  }, []);

  // Carga inicial
  useEffect(() => {
    let active = true;
    void Promise.all([
      fetchJsonSafe<{
        atendimentos?: AtendimentoDiaDTO[];
        server_now?: string;
        error?: string;
      }>("/api/atendimentos", { cache: "no-store" }),
      fetchJsonSafe<{ indicadores?: IndicadorDTO[] }>("/api/indicadores", {
        cache: "no-store",
      }),
      fetchJsonSafe<{ atendentes?: AtendenteAtivoDTO[] }>("/api/atendentes", {
        cache: "no-store",
      }),
    ]).then(([atRes, indRes, atendRes]) => {
      if (!active) return;
      if (atRes.ok) {
        const list = atRes.data?.atendimentos ?? [];
        setAtendimentos(list);
        void loadCpfsFila(list);
        if (atRes.data?.server_now) {
          const serverTs = Date.parse(atRes.data.server_now);
          if (!Number.isNaN(serverTs)) {
            setClockOffsetMs(serverTs - Date.now());
          }
        }
      } else {
        setLoadError(
          atRes.data?.error ?? "Falha ao carregar fila de atendimentos."
        );
      }
      if (indRes.ok && indRes.data?.indicadores) {
        setIndicadores(indRes.data.indicadores);
      }
      if (atendRes.ok && atendRes.data?.atendentes) {
        setAtendentes(atendRes.data.atendentes);
      }
    });
    return () => {
      active = false;
    };
  }, [loadCpfsFila]);

  // Polling inteligente: pausa quando a aba do navegador esta oculta ou fora da fila ao vivo
  useEffect(() => {
    if (activeTab === "carteira" || activeTab === "historico") return;
    const poll = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void loadAtendimentos();
    }, 30_000);
    return () => clearInterval(poll);
  }, [activeTab, loadAtendimentos]);

  const aguardandoCount = atendimentos.filter(
    (a) => a.status === "aguardando"
  ).length;
  const emAtendimentoCount = atendimentos.filter(
    (a) => a.status === "em_atendimento"
  ).length;

  const cpfMap: Record<string, string> = {};
  for (const [id, val] of Object.entries(sensiveisFilaMap)) {
    if (val?.cpf) cpfMap[id] = val.cpf;
  }

  return (
    <AppShell
      title="Clientes"
      subtitle="Recepção, fila de atendimento em tempo real e carteira previdenciária"
    >
      <div className="space-y-5">
        <div
          role="tablist"
          aria-label="Fluxo operacional de clientes"
          className="flex flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "recepcao"}
            onClick={() => setActiveTab("recepcao")}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
              activeTab === "recepcao"
                ? "bg-[var(--brand-primary)] text-white shadow-xs"
                : "border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            }`}
          >
            <span>Recepção</span>
            {aguardandoCount > 0 ? (
              <Badge tone={activeTab === "recepcao" ? "neutral" : "warning"}>
                {aguardandoCount}
              </Badge>
            ) : null}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "comercial"}
            onClick={() => setActiveTab("comercial")}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
              activeTab === "comercial"
                ? "bg-[var(--brand-primary)] text-white shadow-xs"
                : "border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            }`}
          >
            <span>Atendimento</span>
            {aguardandoCount + emAtendimentoCount > 0 ? (
              <Badge tone={activeTab === "comercial" ? "neutral" : "brand"}>
                {aguardandoCount + emAtendimentoCount}
              </Badge>
            ) : null}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "carteira"}
            onClick={() => setActiveTab("carteira")}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
              activeTab === "carteira"
                ? "bg-[var(--brand-primary)] text-white shadow-xs"
                : "border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            }`}
          >
            <span>Base de Clientes</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "historico"}
            onClick={() => setActiveTab("historico")}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
              activeTab === "historico"
                ? "bg-[var(--brand-primary)] text-white shadow-xs"
                : "border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            }`}
          >
            <IconHistory className="h-4 w-4" />
            <span>Histórico</span>
          </button>
        </div>

        {loadError ? (
          <Alert tone="warning" className="text-xs">
            {loadError}
          </Alert>
        ) : null}

        {activeTab === "recepcao" ? (
          <RecepcaoTab
            atendimentos={atendimentos}
            indicadores={indicadores}
            clockOffsetMs={clockOffsetMs}
            cpfMap={cpfMap}
            onRefreshAtendimentos={loadAtendimentos}
            onRefreshIndicadores={loadIndicadores}
            onGoToComercial={() => setActiveTab("comercial")}
            onOpenClientDrawer={openClientDrawer}
          />
        ) : activeTab === "comercial" ? (
          <ComercialTab
            atendimentos={atendimentos}
            atendentes={atendentes}
            clockOffsetMs={clockOffsetMs}
            sensiveisMap={sensiveisFilaMap}
            mfaVerified={filaMfaVerified}
            onRefresh={loadAtendimentos}
            onOpenClientDrawer={openClientDrawer}
          />
        ) : activeTab === "carteira" ? (
          <CarteiraClientesTab
            refreshKey={carteiraRefreshKey}
            indicadores={indicadores}
            onOpenClientDrawer={openClientDrawer}
          />
        ) : (
          <HistoricoAtendimentosTab
            atendentes={atendentes}
            onOpenClientDrawer={openClientDrawer}
          />
        )}
      </div>

      <ClientDossierDrawer
        clienteId={drawerState?.clienteId ?? null}
        initialTab={drawerState?.tab ?? "mensagens"}
        indicadores={indicadores}
        onClose={() => setDrawerState(null)}
        onUpdated={() => {
          setCarteiraRefreshKey((k) => k + 1);
          void loadAtendimentos();
        }}
      />
    </AppShell>
  );
}
