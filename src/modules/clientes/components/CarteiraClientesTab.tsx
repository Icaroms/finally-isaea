"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import {
  BENEFICIOS_PREVIDENCIARIOS,
  calculateAgeFromIsoDate,
  getBeneficioShortLabel,
  isCadUnicoDesatualizado,
} from "@/shared/previdenciario";
import { Alert, Badge, Button, Card, Input } from "@/shared/ui/primitives";
import type { CarteiraClienteDTO } from "@/modules/clientes/repository";
import type { DrawerTab } from "@/modules/clientes/components/ClientDossierDrawer";

interface CarteiraClientesTabProps {
  refreshKey: number;
  onOpenClientDrawer: (clienteId: string, tab?: DrawerTab) => void;
}

export function CarteiraClientesTab({
  refreshKey,
  onOpenClientDrawer,
}: CarteiraClientesTabProps) {
  const [clientes, setClientes] = useState<CarteiraClienteDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [appliedQ, setAppliedQ] = useState("");
  const [beneficioFiltro, setBeneficioFiltro] = useState<string>("");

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

  // Unico efeito de carga (elimina duplo fetch no submit!)
  useEffect(() => {
    let active = true;
    const qs = new URLSearchParams();
    if (appliedQ.trim()) qs.set("q", appliedQ.trim());
    if (beneficioFiltro) qs.set("beneficio", beneficioFiltro);

    void fetchJsonSafe<{
      clientes?: CarteiraClienteDTO[];
      error?: string;
    }>(`/api/clientes/carteira?${qs.toString()}`, { cache: "no-store" }).then(
      (res) => {
        if (!active) return;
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
      }
    );
    return () => {
      active = false;
    };
  }, [appliedQ, beneficioFiltro, refreshKey, loadSensiveisLote]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setAppliedQ(q);
  }

  return (
    <div className="space-y-5">
      {/* Busca + Filtro por Beneficio */}
      <Card className="space-y-4 p-4">
        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar cliente por nome ou CPF completo (11 digitos)..."
            className="flex-1"
          />
          <Button type="submit" variant="secondary">
            Filtrar
          </Button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setBeneficioFiltro("");
            }}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
              beneficioFiltro === ""
                ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
            }`}
          >
            Todos os Beneficios
          </button>
          {BENEFICIOS_PREVIDENCIARIOS.map((b) => (
            <button
              key={b.value}
              type="button"
              onClick={() => {
                setLoading(true);
                setBeneficioFiltro(b.value);
              }}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                beneficioFiltro === b.value
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                  : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
              }`}
            >
              {b.shortLabel}
            </button>
          ))}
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
        ) : clientes.length === 0 ? (
          <p className="p-8 text-center text-sm text-[var(--text-muted)]">
            Nenhum cliente encontrado com os filtros atuais.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[var(--border-subtle)] text-left text-sm">
              <thead className="bg-[var(--surface-muted)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">CPF</th>
                  <th className="px-4 py-3">Senha Gov.br</th>
                  <th className="px-4 py-3">Beneficios</th>
                  <th className="px-4 py-3">Contato / CadUnico</th>
                  <th className="px-4 py-3">Indicador</th>
                  <th className="px-4 py-3 text-right">Dossie</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {clientes.map((cl) => {
                  const idade = calculateAgeFromIsoDate(cl.data_nascimento);
                  const cadAlert = isCadUnicoDesatualizado(
                    cl.cadunico_status,
                    cl.cadunico_ultima_atualizacao
                  );
                  const sens = sensiveisMap[cl.id];
                  return (
                    <tr
                      key={cl.id}
                      className="transition hover:bg-[var(--surface-muted)]/60"
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[var(--text-primary)]">
                          {cl.nome_completo}
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {idade !== null ? `${idade} anos` : "Idade N/I"}
                          {cl.cid_principal
                            ? ` · CID: ${cl.cid_principal}`
                            : ""}
                        </p>
                        {cl.contrato_assinado || cl.procuracao_assinada ? (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {cl.contrato_assinado ? (
                              <Badge tone="success">Contrato assinado</Badge>
                            ) : null}
                            {cl.procuracao_assinada ? (
                              <Badge tone="success">Procuracao assinada</Badge>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[var(--text-primary)]">
                        {sens?.cpf ?? cl.cpf_mascarado}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[var(--text-secondary)]">
                        {listMfaVerified ? (
                          sens?.pode_ver_senha_gov ? (
                            sens.senha_gov ?? (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenClientDrawer(cl.id, "ficha")
                                }
                                className="font-sans text-[11px] text-[var(--brand-text)] hover:underline"
                              >
                                + Cadastrar
                              </button>
                            )
                          ) : (
                            <span className="font-sans text-[11px] text-[var(--text-muted)]">
                              Restrito
                            </span>
                          )
                        ) : cl.possui_senha_gov ? (
                          "••••••••"
                        ) : (
                          <span className="font-sans text-[11px] text-[var(--text-muted)]">
                            —
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {cl.beneficios.length === 0 ? (
                            <Badge tone="neutral">Nao definido</Badge>
                          ) : (
                            cl.beneficios.map((b) => (
                              <Badge key={b} tone="brand">
                                {getBeneficioShortLabel(b)}
                              </Badge>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p className="text-[var(--text-secondary)]">
                          {cl.telefone ?? "Sem telefone"}{" "}
                          {cl.telefone ? `(${cl.telefone_tipo})` : ""}
                        </p>
                        <div className="mt-1">
                          {cl.cadunico_status === "nao_possui" ? (
                            <Badge tone="neutral">Sem CadUnico</Badge>
                          ) : cl.cadunico_status === "possui_sem_data" ? (
                            <Badge tone="warning">
                              CadUnico (data desconhecida)
                            </Badge>
                          ) : cl.cadunico_status === "possui" ? (
                            <Badge tone={cadAlert ? "warning" : "success"}>
                              CadUnico: {cl.cadunico_ultima_atualizacao}
                              {cadAlert ? " (>24m)" : ""}
                            </Badge>
                          ) : (
                            <span className="text-[11px] text-[var(--text-muted)]">
                              CadUnico nao informado
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                        {cl.indicador_nome ?? cl.indicador_avulso ?? "-"}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => onOpenClientDrawer(cl.id, "mensagens")}
                        >
                          Abrir ficha ({cl.total_mensagens} msgs)
                        </Button>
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
