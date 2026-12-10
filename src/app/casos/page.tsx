"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getSaoPauloDateIso } from "@/shared/dates";
import { fetchJsonSafe } from "@/shared/fetch-json";

type FiltroRapido = "todos" | "meus_casos" | "em_exigencia" | "vencendo_7d";

interface ClienteItem {
  id: string;
  nome_completo: string;
  cpf_mascarado: string;
}

interface ColaboradorResumo {
  id: string;
  nome_completo: string;
  papel: string;
}

interface CasoItem {
  id: string;
  cliente_id: string;
  cliente_nome: string;
  cliente_cpf_mascarado: string;
  titulo: string;
  especie_beneficio: string;
  esfera: string;
  status: string;
  numero_beneficio: string | null;
  der: string | null;
  prazo_fatal: string | null;
  responsavel_id: string | null;
  responsavel_nome: string | null;
  responsavel_status?: string | null;
}

interface PrazoItem {
  id: string;
  caso_id: string;
  tipo: string;
  titulo: string;
  descricao: string | null;
  data_limite: string;
  status: "pendente" | "concluido" | "cancelado";
}

interface ApiErrorPayload {
  error?: string;
  request_id?: string;
}

const ESPECIES = [
  { value: "B31_auxilio_incapacidade", label: "B31 - Auxilio Incapacidade" },
  {
    value: "B32_aposentadoria_incapacidade",
    label: "B32 - Aposentadoria Incapacidade",
  },
  { value: "B41_aposentadoria_idade", label: "B41 - Aposentadoria Idade" },
  { value: "B42_aposentadoria_tempo", label: "B42 - Aposentadoria Tempo" },
  {
    value: "B46_aposentadoria_especial",
    label: "B46 - Aposentadoria Especial",
  },
  { value: "B87_bpc_deficiencia", label: "B87 - BPC Deficiencia" },
  { value: "B88_bpc_idoso", label: "B88 - BPC Idoso" },
  { value: "B21_pensao_morte", label: "B21 - Pensao por Morte" },
  { value: "B91_auxilio_acidente", label: "B91 - Auxilio Acidente" },
  { value: "revisao", label: "Revisao" },
  { value: "planejamento", label: "Planejamento Previdenciario" },
  { value: "outro", label: "Outro" },
];

const ESFERAS = [
  { value: "administrativo_inss", label: "Administrativo INSS" },
  { value: "recursal_crps", label: "Recursal CRPS" },
  { value: "judicial", label: "Judicial" },
];

const STATUS_CASO = [
  { value: "triagem", label: "Triagem" },
  { value: "aguardando_documentos", label: "Aguardando documentos" },
  { value: "em_analise", label: "Em analise" },
  { value: "protocolado_inss", label: "Protocolado INSS" },
  { value: "em_exigencia", label: "Em exigencia" },
  { value: "aguardando_pericia", label: "Aguardando pericia" },
  { value: "concedido", label: "Concedido" },
  { value: "indeferido_recurso", label: "Indeferido / Recurso" },
  { value: "arquivado", label: "Arquivado" },
];

const TIPOS_PRAZO = [
  { value: "exigencia_inss", label: "Exigencia INSS" },
  { value: "pericia_medica", label: "Pericia Medica" },
  { value: "avaliacao_social", label: "Avaliacao Social" },
  { value: "audiencia", label: "Audiencia" },
  { value: "prazo_recursal", label: "Prazo Recursal" },
  { value: "outro", label: "Outro" },
];

function getPrazoBadgeClass(prazoIso: string | null): string {
  if (!prazoIso) return "bg-slate-100 text-slate-600";
  const today = getSaoPauloDateIso(0);
  const sevenIso = getSaoPauloDateIso(7);

  if (prazoIso < today) return "bg-red-100 text-red-800 font-semibold";
  if (prazoIso <= sevenIso) return "bg-amber-100 text-amber-900 font-semibold";
  return "bg-slate-100 text-slate-700";
}

function formatError(fallback: string, payload: ApiErrorPayload | null): string {
  const base = payload?.error ?? fallback;
  return payload?.request_id
    ? `${base} (Protocolo: ${payload.request_id})`
    : base;
}

async function queryWorkspaceData(
  q: string,
  filtro: FiltroRapido,
  clienteSearch: string
): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  casos: CasoItem[];
  clientes: ClienteItem[];
  colaboradores: ColaboradorResumo[];
}> {
  const casosParams = new URLSearchParams();
  if (q.trim()) casosParams.set("q", q.trim());
  if (filtro !== "todos") casosParams.set("filtro", filtro);

  const clientesParams = new URLSearchParams();
  if (clienteSearch.trim()) clientesParams.set("q", clienteSearch.trim());
  clientesParams.set("limit", "50");

  const [casosRes, clientesRes, colabRes] = await Promise.all([
    fetchJsonSafe<ApiErrorPayload & { casos?: CasoItem[] }>(
      `/api/casos?${casosParams.toString()}`,
      { cache: "no-store" }
    ),
    fetchJsonSafe<ApiErrorPayload & { clientes?: ClienteItem[] }>(
      `/api/clientes?${clientesParams.toString()}`,
      { cache: "no-store" }
    ),
    fetchJsonSafe<
      ApiErrorPayload & { colaboradores?: ColaboradorResumo[] }
    >("/api/colaboradores/resumo", { cache: "no-store" }),
  ]);

  if (!casosRes.ok) {
    return {
      ok: false,
      status: casosRes.status,
      error: formatError("Falha ao carregar casos.", casosRes.data),
      casos: [],
      clientes: [],
      colaboradores: [],
    };
  }

  if (!clientesRes.ok) {
    return {
      ok: false,
      status: clientesRes.status,
      error: formatError("Falha ao carregar lista de clientes.", clientesRes.data),
      casos: casosRes.data?.casos ?? [],
      clientes: [],
      colaboradores: [],
    };
  }

  if (!colabRes.ok) {
    return {
      ok: false,
      status: colabRes.status,
      error: formatError("Falha ao carregar lista de equipe.", colabRes.data),
      casos: casosRes.data?.casos ?? [],
      clientes: clientesRes.data?.clientes ?? [],
      colaboradores: [],
    };
  }

  return {
    ok: true,
    status: 200,
    casos: casosRes.data?.casos ?? [],
    clientes: clientesRes.data?.clientes ?? [],
    colaboradores: colabRes.data?.colaboradores ?? [],
  };
}

async function queryPrazos(casoId: string): Promise<{
  ok: boolean;
  error?: string;
  prazos: PrazoItem[];
}> {
  const res = await fetchJsonSafe<
    ApiErrorPayload & { prazos?: PrazoItem[] }
  >(`/api/casos/${casoId}/prazos`, { cache: "no-store" });

  if (!res.ok) {
    return {
      ok: false,
      error: formatError("Erro ao listar prazos.", res.data),
      prazos: [],
    };
  }

  return { ok: true, prazos: res.data?.prazos ?? [] };
}

export default function CasosPage() {
  const [casos, setCasos] = useState<CasoItem[]>([]);
  const [clientes, setClientes] = useState<ClienteItem[]>([]);
  const [colaboradores, setColaboradores] = useState<ColaboradorResumo[]>([]);
  const [loading, setLoading] = useState(true);
  const [authStatus, setAuthStatus] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [filtro, setFiltro] = useState<FiltroRapido>("todos");
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const [showClienteForm, setShowClienteForm] = useState(false);
  const [cliNome, setCliNome] = useState("");
  const [cliCpf, setCliCpf] = useState("");
  const [cliDataNasc, setCliDataNasc] = useState("");
  const [cliTelefone, setCliTelefone] = useState("");
  const [cliEmail, setCliEmail] = useState("");
  const [savingCliente, setSavingCliente] = useState(false);

  const [showCasoForm, setShowCasoForm] = useState(false);
  const [clienteSearchInput, setClienteSearchInput] = useState("");
  const [clienteSearchActive, setClienteSearchActive] = useState("");
  const [casoClienteId, setCasoClienteId] = useState("");
  const [casoTitulo, setCasoTitulo] = useState("");
  const [casoEspecie, setCasoEspecie] = useState("B31_auxilio_incapacidade");
  const [casoEsfera, setCasoEsfera] = useState("administrativo_inss");
  const [casoNb, setCasoNb] = useState("");
  const [casoDer, setCasoDer] = useState("");
  const [casoRespId, setCasoRespId] = useState("");
  const [savingCaso, setSavingCaso] = useState(false);

  const [selectedCasoId, setSelectedCasoId] = useState<string | null>(null);
  const [prazos, setPrazos] = useState<PrazoItem[]>([]);
  const [loadingPrazos, setLoadingPrazos] = useState(false);
  const [prazoTipo, setPrazoTipo] = useState("exigencia_inss");
  const [prazoTitulo, setPrazoTitulo] = useState("");
  const [prazoData, setPrazoData] = useState("");
  const [savingPrazo, setSavingPrazo] = useState(false);

  const selectedCaso =
    casos.find((c) => c.id === selectedCasoId) ?? null;

  const syncClientesState = useCallback((lista: ClienteItem[]) => {
    setClientes(lista);
    setCasoClienteId((prev) => {
      if (prev && lista.some((c) => c.id === prev)) return prev;
      return lista[0]?.id ?? "";
    });
  }, []);

  const reloadData = useCallback(
    async (qVal: string, fVal: FiltroRapido, cliSearch: string) => {
      setLoading(true);
      const result = await queryWorkspaceData(qVal, fVal, cliSearch);
      if (!result.ok) {
        if (result.status === 401 || result.status === 403) {
          setAuthStatus(result.status);
          setCasos([]);
        }
        setFeedback(result.error ?? null);
      } else {
        setAuthStatus(null);
        setCasos(result.casos);
        syncClientesState(result.clientes);
        setColaboradores(result.colaboradores);
      }
      setLoading(false);
    },
    [syncClientesState]
  );

  useEffect(() => {
    let active = true;
    void queryWorkspaceData(activeQuery, filtro, clienteSearchActive).then(
      (result) => {
        if (!active) return;
        if (!result.ok) {
          if (result.status === 401 || result.status === 403) {
            setAuthStatus(result.status);
            setCasos([]);
          }
          setFeedback(result.error ?? null);
        } else {
          setAuthStatus(null);
          setCasos(result.casos);
          syncClientesState(result.clientes);
          setColaboradores(result.colaboradores);
        }
        setLoading(false);
      }
    );
    return () => {
      active = false;
    };
  }, [activeQuery, filtro, clienteSearchActive, syncClientesState]);

  async function openPrazosDrawer(casoId: string) {
    setSelectedCasoId(casoId);
    setLoadingPrazos(true);
    const res = await queryPrazos(casoId);
    if (!res.ok) {
      setFeedback(res.error ?? null);
      setPrazos([]);
    } else {
      setPrazos(res.prazos);
    }
    setLoadingPrazos(false);
  }

  async function handleCreateCliente(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingCliente(true);
    setFeedback(null);

    const res = await fetchJsonSafe<
      ApiErrorPayload & { cliente?: ClienteItem }
    >("/api/clientes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nome_completo: cliNome,
        cpf: cliCpf,
        data_nascimento: cliDataNasc || null,
        telefone: cliTelefone || null,
        email: cliEmail || null,
      }),
    });

    setSavingCliente(false);
    if (!res.ok || !res.data?.cliente) {
      setFeedback(formatError("Falha ao cadastrar cliente.", res.data));
      return;
    }

    setCasoClienteId(res.data.cliente.id);
    setCliNome("");
    setCliCpf("");
    setCliDataNasc("");
    setCliTelefone("");
    setCliEmail("");
    setShowClienteForm(false);
    setFeedback(
      `Cliente ${res.data.cliente.nome_completo} cadastrado com sucesso.`
    );
    await reloadData(activeQuery, filtro, clienteSearchActive);
  }

  async function handleCreateCaso(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingCaso(true);
    setFeedback(null);

    const res = await fetchJsonSafe<ApiErrorPayload & { caso?: CasoItem }>(
      "/api/casos",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cliente_id: casoClienteId,
          titulo: casoTitulo,
          especie_beneficio: casoEspecie,
          esfera: casoEsfera,
          numero_beneficio: casoNb || null,
          der: casoDer || null,
          responsavel_id: casoRespId || null,
        }),
      }
    );

    setSavingCaso(false);
    if (!res.ok || !res.data?.caso) {
      setFeedback(formatError("Falha ao criar caso.", res.data));
      return;
    }

    setCasoTitulo("");
    setCasoNb("");
    setCasoDer("");
    setShowCasoForm(false);
    setFeedback(`Caso "${res.data.caso.titulo}" aberto com sucesso.`);
    await reloadData(activeQuery, filtro, clienteSearchActive);
  }

  async function handleUpdateCasoField(
    casoId: string,
    patch: Record<string, unknown>
  ) {
    setUpdatingId(casoId);
    setFeedback(null);

    const res = await fetchJsonSafe<ApiErrorPayload>(`/api/casos/${casoId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });

    setUpdatingId(null);
    if (!res.ok) {
      setFeedback(formatError("Falha ao atualizar caso.", res.data));
      return;
    }

    await reloadData(activeQuery, filtro, clienteSearchActive);
  }

  async function handleCreatePrazo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedCasoId) return;

    setSavingPrazo(true);
    setFeedback(null);

    const res = await fetchJsonSafe<ApiErrorPayload>(
      `/api/casos/${selectedCasoId}/prazos`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipo: prazoTipo,
          titulo: prazoTitulo,
          data_limite: prazoData,
        }),
      }
    );

    setSavingPrazo(false);
    if (!res.ok) {
      setFeedback(formatError("Falha ao registrar prazo.", res.data));
      return;
    }

    setPrazoTitulo("");
    setPrazoData("");
    await openPrazosDrawer(selectedCasoId);
    await reloadData(activeQuery, filtro, clienteSearchActive);
  }

  async function handleUpdatePrazoStatus(
    prazoId: string,
    status: "pendente" | "concluido" | "cancelado"
  ) {
    if (!selectedCasoId) return;

    const res = await fetchJsonSafe<ApiErrorPayload>(`/api/prazos/${prazoId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });

    if (!res.ok) {
      setFeedback(formatError("Falha ao atualizar prazo.", res.data));
      return;
    }

    await openPrazosDrawer(selectedCasoId);
    await reloadData(activeQuery, filtro, clienteSearchActive);
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActiveQuery(searchInput);
  }

  return (
    <main className="mx-auto min-h-screen max-w-7xl px-6 py-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Casos Previdenciarios
          </h1>
          <p className="text-sm text-slate-600">
            Tabela operacional de clientes, beneficios, responsaveis e prazos
            fatais.
          </p>
        </div>

        <nav className="flex flex-wrap items-center gap-2 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setShowClienteForm((v) => !v);
              setShowCasoForm(false);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 hover:bg-slate-50"
          >
            + Novo Cliente
          </button>
          <button
            type="button"
            onClick={() => {
              setShowCasoForm((v) => !v);
              setShowClienteForm(false);
            }}
            className="rounded-lg bg-slate-900 px-3 py-2 text-white hover:bg-slate-800"
          >
            + Novo Caso
          </button>
          <Link
            href="/equipe"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-700 hover:bg-slate-50"
          >
            Equipe
          </Link>
          <Link
            href="/mfa"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-700 hover:bg-slate-50"
          >
            MFA
          </Link>
          <Link
            href="/login"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-700 hover:bg-slate-50"
          >
            Sessao
          </Link>
        </nav>
      </header>

      {authStatus === 401 || authStatus === 403 ? (
        <section className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
          <p>{feedback ?? "Acesso nao autorizado."}</p>
          <Link
            href="/login"
            className="mt-3 inline-block rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white"
          >
            Ir para Login
          </Link>
        </section>
      ) : (
        <div className="mt-6 space-y-6">
          {feedback ? (
            <p className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-800 shadow-sm">
              {feedback}
            </p>
          ) : null}

          {showClienteForm ? (
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900">
                Cadastrar Cliente (CPF unico ativo)
              </h2>
              <form
                onSubmit={handleCreateCliente}
                className="mt-3 grid gap-3 sm:grid-cols-6"
              >
                <input
                  type="text"
                  required
                  minLength={3}
                  value={cliNome}
                  onChange={(e) => setCliNome(e.target.value)}
                  placeholder="Nome completo"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
                />
                <input
                  type="text"
                  required
                  value={cliCpf}
                  onChange={(e) => setCliCpf(e.target.value)}
                  placeholder="CPF (apenas numeros ou 000.000.000-00)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
                />
                <input
                  type="date"
                  aria-label="Data de nascimento"
                  value={cliDataNasc}
                  onChange={(e) => setCliDataNasc(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  value={cliTelefone}
                  onChange={(e) => setCliTelefone(e.target.value)}
                  placeholder="Telefone / WhatsApp"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="email"
                  value={cliEmail}
                  onChange={(e) => setCliEmail(e.target.value)}
                  placeholder="E-mail (opcional)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-4"
                />
                <button
                  type="submit"
                  disabled={savingCliente}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 sm:col-span-2"
                >
                  {savingCliente ? "Salvando..." : "Salvar Cliente"}
                </button>
              </form>
            </section>
          ) : null}

          {showCasoForm ? (
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Abrir Novo Caso Previdenciario (1:N com Cliente)
                </h2>
                <div className="flex gap-2">
                  <input
                    type="search"
                    value={clienteSearchInput}
                    onChange={(e) => setClienteSearchInput(e.target.value)}
                    placeholder="Filtrar cliente por nome ou CPF completo..."
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setClienteSearchActive(clienteSearchInput)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Filtrar clientes
                  </button>
                </div>
              </div>
              {clientes.length === 0 ? (
                <p className="mt-2 text-xs text-amber-800">
                  Nenhum cliente listado. Cadastre um cliente ou ajuste o filtro
                  de clientes.
                </p>
              ) : (
                <form
                  onSubmit={handleCreateCaso}
                  className="mt-3 grid gap-3 sm:grid-cols-4"
                >
                  <select
                    required
                    value={casoClienteId}
                    onChange={(e) => setCasoClienteId(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
                  >
                    {clientes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome_completo} ({c.cpf_mascarado})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={casoTitulo}
                    onChange={(e) => setCasoTitulo(e.target.value)}
                    placeholder="Titulo da demanda (ex.: B31 Auxilio Doenca)"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
                  />
                  <select
                    value={casoEspecie}
                    onChange={(e) => setCasoEspecie(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {ESPECIES.map((esp) => (
                      <option key={esp.value} value={esp.value}>
                        {esp.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={casoEsfera}
                    onChange={(e) => setCasoEsfera(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {ESFERAS.map((esf) => (
                      <option key={esf.value} value={esf.value}>
                        {esf.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={casoNb}
                    onChange={(e) => setCasoNb(e.target.value)}
                    placeholder="NB (Numero Beneficio)"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="date"
                    aria-label="DER"
                    value={casoDer}
                    onChange={(e) => setCasoDer(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <select
                    value={casoRespId}
                    onChange={(e) => setCasoRespId(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
                  >
                    <option value="">Responsavel: eu mesmo</option>
                    {colaboradores.map((col) => (
                      <option key={col.id} value={col.id}>
                        {col.nome_completo} ({col.papel})
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={savingCaso}
                    className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 sm:col-span-2"
                  >
                    {savingCaso ? "Criando..." : "Criar Caso"}
                  </button>
                </form>
              )}
            </section>
          ) : null}

          <section className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["todos", "Todos os casos"],
                  ["meus_casos", "Meus casos"],
                  ["em_exigencia", "Em exigencia INSS"],
                  ["vencendo_7d", "Vencendo em 7 dias"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFiltro(key)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                    filtro === key
                      ? "bg-slate-900 text-white"
                      : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSearchSubmit} className="flex gap-2">
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Buscar por Nome, NB ou CPF completo..."
                className="w-72 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
              <button
                type="submit"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                Buscar
              </button>
            </form>
          </section>

          <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            {loading ? (
              <p className="p-6 text-sm text-slate-500">
                Carregando casos previdenciarios...
              </p>
            ) : casos.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">
                Nenhum caso encontrado para os filtros selecionados.
              </p>
            ) : (
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Cliente</th>
                    <th className="px-4 py-3">Caso / Beneficio</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Responsavel</th>
                    <th className="px-4 py-3">Prazo Fatal</th>
                    <th className="px-4 py-3 text-right">Acoes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {casos.map((caso) => (
                    <tr key={caso.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">
                          {caso.cliente_nome}
                        </p>
                        <p className="font-mono text-xs text-slate-500">
                          {caso.cliente_cpf_mascarado}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">
                          {caso.titulo}
                        </p>
                        <p className="text-xs text-slate-500">
                          {caso.especie_beneficio} • {caso.esfera}
                          {caso.numero_beneficio
                            ? ` • NB ${caso.numero_beneficio}`
                            : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          aria-label={`Status de ${caso.titulo}`}
                          value={caso.status}
                          disabled={updatingId === caso.id}
                          onChange={(e) =>
                            void handleUpdateCasoField(caso.id, {
                              status: e.target.value,
                            })
                          }
                          className="rounded border border-slate-300 px-2 py-1 text-xs"
                        >
                          {STATUS_CASO.map((st) => (
                            <option key={st.value} value={st.value}>
                              {st.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          aria-label={`Responsavel de ${caso.titulo}`}
                          value={caso.responsavel_id ?? ""}
                          disabled={updatingId === caso.id}
                          onChange={(e) =>
                            void handleUpdateCasoField(caso.id, {
                              responsavel_id: e.target.value || null,
                            })
                          }
                          className="rounded border border-slate-300 px-2 py-1 text-xs"
                        >
                          <option value="">Sem responsavel</option>
                          {caso.responsavel_id &&
                          caso.responsavel_status === "inativo" ? (
                            <option value={caso.responsavel_id} disabled>
                              {caso.responsavel_nome ?? "Desligado"} (inativo)
                            </option>
                          ) : null}
                          {colaboradores.map((col) => (
                            <option key={col.id} value={col.id}>
                              {col.nome_completo}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs ${getPrazoBadgeClass(
                            caso.prazo_fatal
                          )}`}
                        >
                          {caso.prazo_fatal ?? "Sem prazo"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void openPrazosDrawer(caso.id)}
                          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Prazos / Exigencias
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}

      {selectedCaso ? (
        <aside className="fixed inset-y-0 right-0 z-30 flex w-full max-w-md flex-col border-l border-slate-200 bg-white p-6 shadow-xl">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Prazos e Exigencias
              </h2>
              <p className="text-xs text-slate-600">
                {selectedCaso.cliente_nome} — {selectedCaso.titulo}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Proximo prazo fatal: {selectedCaso.prazo_fatal ?? "Sem prazo"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedCasoId(null)}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs text-slate-700"
            >
              Fechar
            </button>
          </div>

          <form
            onSubmit={handleCreatePrazo}
            className="mt-4 space-y-3 border-b border-slate-200 pb-4"
          >
            <select
              value={prazoTipo}
              onChange={(e) => setPrazoTipo(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {TIPOS_PRAZO.map((tp) => (
                <option key={tp.value} value={tp.value}>
                  {tp.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              minLength={3}
              value={prazoTitulo}
              onChange={(e) => setPrazoTitulo(e.target.value)}
              placeholder="Descricao objetiva (ex.: Cumprir exigencia PPP)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="flex gap-2">
              <input
                type="date"
                required
                value={prazoData}
                onChange={(e) => setPrazoData(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={savingPrazo}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {savingPrazo ? "Salvando..." : "Adicionar"}
              </button>
            </div>
          </form>

          <div className="mt-4 flex-1 space-y-3 overflow-y-auto">
            {loadingPrazos ? (
              <p className="text-xs text-slate-500">Carregando prazos...</p>
            ) : prazos.length === 0 ? (
              <p className="text-xs text-slate-500">
                Nenhum prazo ou exigencia registrado neste caso.
              </p>
            ) : (
              prazos.map((pz) => (
                <div
                  key={pz.id}
                  className="rounded-lg border border-slate-200 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {pz.titulo}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 ${
                        pz.status === "pendente"
                          ? getPrazoBadgeClass(pz.data_limite)
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {pz.data_limite} • {pz.status}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-500">{pz.tipo}</p>
                  {pz.status === "pendente" ? (
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void handleUpdatePrazoStatus(pz.id, "concluido")
                        }
                        className="rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-800"
                      >
                        Concluir
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleUpdatePrazoStatus(pz.id, "cancelado")
                        }
                        className="rounded border border-slate-300 px-2.5 py-1 text-[11px] text-slate-700"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </aside>
      ) : null}
    </main>
  );
}
