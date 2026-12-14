"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import { AppShell } from "@/shared/ui/AppShell";
import { Alert, Badge } from "@/shared/ui/primitives";
import { RecepcaoTab } from "@/modules/clientes/components/RecepcaoTab";
import { ComercialTab } from "@/modules/clientes/components/ComercialTab";
import { CarteiraClientesTab } from "@/modules/clientes/components/CarteiraClientesTab";
import type { AtendimentoDiaDTO } from "@/modules/atendimentos/repository";
import type { IndicadorDTO } from "@/modules/indicadores/repository";
import type { AtendenteAtivoDTO } from "@/modules/cargos/repository";

type ActiveTab = "recepcao" | "comercial" | "carteira";

export default function ClientesPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("recepcao");
  const [atendimentos, setAtendimentos] = useState<AtendimentoDiaDTO[]>([]);
  const [indicadores, setIndicadores] = useState<IndicadorDTO[]>([]);
  const [atendentes, setAtendentes] = useState<AtendenteAtivoDTO[]>([]);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loadError, setLoadError] = useState<string | null>(null);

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
    setAtendimentos(res.data?.atendimentos ?? []);
    if (res.data?.server_now) {
      const serverTs = Date.parse(res.data.server_now);
      if (!Number.isNaN(serverTs)) {
        setClockOffsetMs(serverTs - Date.now());
      }
    }
  }, []);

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
        setAtendimentos(atRes.data?.atendimentos ?? []);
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
  }, []);

  // Tick de 1 segundo para cronometros ao vivo + refresh automatico da fila a cada 30s
  useEffect(() => {
    const tick = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    const poll = setInterval(() => {
      void loadAtendimentos();
    }, 30000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [loadAtendimentos]);

  const aguardandoCount = atendimentos.filter(
    (a) => a.status === "aguardando"
  ).length;
  const emAtendimentoCount = atendimentos.filter(
    (a) => a.status === "em_atendimento"
  ).length;

  return (
    <AppShell
      title="Clientes"
      subtitle="Recepcao, fila comercial em tempo real e carteira previdenciaria"
    >
      <div className="space-y-5">
        {/* Abas principais */}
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
            <span>Recepcao</span>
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
            nowMs={nowMs}
            onRefreshAtendimentos={loadAtendimentos}
            onRefreshIndicadores={loadIndicadores}
            onGoToComercial={() => setActiveTab("comercial")}
          />
        ) : activeTab === "comercial" ? (
          <ComercialTab
            atendimentos={atendimentos}
            atendentes={atendentes}
            clockOffsetMs={clockOffsetMs}
            nowMs={nowMs}
            onRefresh={loadAtendimentos}
          />
        ) : (
          <CarteiraClientesTab indicadores={indicadores} />
        )}
      </div>
    </AppShell>
  );
}
