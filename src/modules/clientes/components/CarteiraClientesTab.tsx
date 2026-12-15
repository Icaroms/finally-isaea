"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import {
  BENEFICIOS_PREVIDENCIARIOS,
  formatPhoneInput,
  getBeneficioShortLabel,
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
  const [statusFiltro, setStatusFiltro] = useState<
    | "todos"
    | "com_contrato"
    | "sem_contrato"
    | "com_procuracao"
    | "sem_gov"
  >("todos");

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

  const clientesFiltrados = clientes.filter((cl) => {
    if (statusFiltro === "com_contrato") return Boolean(cl.contrato_assinado);
    if (statusFiltro === "sem_contrato") return !cl.contrato_assinado;
    if (statusFiltro === "com_procuracao")
      return Boolean(cl.procuracao_assinada);
    if (statusFiltro === "sem_gov") return !cl.possui_senha_gov;
    return true;
  });

  const hasActiveFilters =
    appliedQ.trim() !== "" ||
    beneficioFiltro !== "" ||
    statusFiltro !== "todos";

  return (
    <div className="space-y-5">
      {/* Busca + Filtro por Beneficio e Assinaturas */}
      <Card className="space-y-4 p-4">
        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar cliente por nome ou CPF completo (11 dígitos)..."
            className="flex-1"
          />
          <Button type="submit" variant="secondary">
            Filtrar
          </Button>
          {hasActiveFilters ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setQ("");
                setAppliedQ("");
                setBeneficioFiltro("");
                setStatusFiltro("todos");
              }}
            >
              Limpar filtros
            </Button>
          ) : null}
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
            Todos os Benefícios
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

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { value: "todos", label: "Todos" },
                { value: "com_contrato", label: "Com Contrato" },
                { value: "sem_contrato", label: "Sem Contrato" },
                { value: "com_procuracao", label: "Com Procuração" },
                { value: "sem_gov", label: "Sem Senha Gov.br" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setStatusFiltro(opt.value)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                  statusFiltro === opt.value
                    ? "border-[var(--brand-primary)]/60 bg-[var(--brand-soft)] text-[var(--brand-text)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {!loading ? (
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
                        {cl.cid_principal ? (
                          <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                            CID: {cl.cid_principal}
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
                                + Cadastrar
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
                        {cl.telefone ? (
                          <span>
                            {formatPhoneInput(cl.telefone)}{" "}
                            <span className="text-[var(--text-muted)]">
                              ({cl.telefone_tipo})
                            </span>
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
                        {cl.indicador_nome ?? cl.indicador_avulso ?? "-"}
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
