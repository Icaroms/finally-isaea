"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import {
  BENEFICIOS_PREVIDENCIARIOS,
  buildWhatsAppUrl,
  calculateAgeFromIsoDate,
  formatCpfInput,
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
  isCadUnicoDesatualizado,
  MESAS_ATENDIMENTO,
  normalizeUpperName,
  parseCidsList,
  PRIORIDADES_FILA,
  REPRESENTANTE_TIPOS,
  suggestBeneficiosByBirthDate,
  type BeneficioPrevidenciario,
  type CadUnicoStatus,
  type GovBrSituacao,
  type MesaAtendimento,
  type PrioridadeFila,
  type RepresentanteTipo,
  type TelefoneAdicional,
  type TelefoneTipo,
} from "@/shared/previdenciario";
import {
  IconFlag,
  IconKey,
  IconMessageSquare,
  IconStar,
  IconUserCheck,
  IconWhatsApp,
} from "@/shared/ui/icons";
import { RichMessageEditor } from "@/modules/clientes/components/RichMessageBox";
import { LiveTimer } from "@/modules/clientes/components/LiveTimer";
import type { DrawerTab } from "@/modules/clientes/components/ClientDossierDrawer";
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
import type { AtendimentoDiaDTO } from "@/modules/atendimentos/repository";
import type { IndicadorDTO } from "@/modules/indicadores/repository";
import type { CarteiraClienteDTO } from "@/modules/clientes/repository";

interface RecepcaoTabProps {
  atendimentos: AtendimentoDiaDTO[];
  indicadores: IndicadorDTO[];
  clockOffsetMs: number;
  cpfMap?: Record<string, string>;
  onRefreshAtendimentos: () => Promise<void>;
  onRefreshIndicadores: () => Promise<void>;
  onGoToComercial: () => void;
  onOpenClientDrawer: (clienteId: string, tab?: DrawerTab) => void;
}

export function RecepcaoTab({
  atendimentos,
  indicadores,
  clockOffsetMs,
  cpfMap,
  onRefreshAtendimentos,
  onRefreshIndicadores,
  onGoToComercial,
  onOpenClientDrawer,
}: RecepcaoTabProps) {
  // Busca rapida (cliente ja cadastrado)
  const [searchTerm, setSearchTerm] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<CarteiraClienteDTO[]>([]);
  const [searchTouched, setSearchTouched] = useState(false);
  const [selectedExisting, setSelectedExisting] =
    useState<CarteiraClienteDTO | null>(null);
  const [quickMesa, setQuickMesa] = useState<MesaAtendimento>("consultor");
  const [quickBeneficio, setQuickBeneficio] = useState<string>("avaliar");
  const [quickPrioridades, setQuickPrioridades] = useState<PrioridadeFila[]>([]);
  const [quickObs, setQuickObs] = useState("");
  const [checkingIn, setCheckingIn] = useState(false);

  // Novo cliente + check-in
  const [showNewForm, setShowNewForm] = useState(false);
  const [nome, setNome] = useState("");
  const [cpf, setCpf] = useState("");
  const [duplicateCliente, setDuplicateCliente] =
    useState<CarteiraClienteDTO | null>(null);
  const [dataNascimento, setDataNascimento] = useState("");
  const [possuiRepresentante, setPossuiRepresentante] = useState(false);
  const [representanteTipo, setRepresentanteTipo] =
    useState<RepresentanteTipo>("representante_legal");
  const [representanteNome, setRepresentanteNome] = useState("");
  const [representanteVinculo, setRepresentanteVinculo] = useState("");
  const [representanteCpf, setRepresentanteCpf] = useState("");
  const [govbrSituacao, setGovbrSituacao] =
    useState<GovBrSituacao>("nao_informado");
  const [govbrObservacao, setGovbrObservacao] = useState("");
  const [telefone, setTelefone] = useState("");
  const [telefoneTipo, setTelefoneTipo] = useState<TelefoneTipo>("titular");
  const [telefonesAdicionais, setTelefonesAdicionais] = useState<
    TelefoneAdicional[]
  >([]);
  const [beneficio, setBeneficio] = useState<string>("avaliar");
  const [cadUnicoNaoTem, setCadUnicoNaoTem] = useState(false);
  const [cadUnicoNaoSabeData, setCadUnicoNaoSabeData] = useState(false);
  const [cadUnicoData, setCadUnicoData] = useState("");
  const [indicadorModo, setIndicadorModo] = useState<
    "nenhum" | "fixo" | "avulso"
  >("nenhum");
  const [indicadorId, setIndicadorId] = useState("");
  const [indicadorAvulso, setIndicadorAvulso] = useState("");
  const [novoIndicadorNome, setNovoIndicadorNome] = useState("");
  const [novoIndicadorEngajado, setNovoIndicadorEngajado] = useState(true);
  const [criandoIndicador, setCriandoIndicador] = useState(false);
  const [showNovoIndicador, setShowNovoIndicador] = useState(false);
  const [cidPrincipal, setCidPrincipal] = useState("");
  const [cidsSecundariosRaw, setCidsSecundariosRaw] = useState("");
  const [mesaDestino, setMesaDestino] = useState<
    MesaAtendimento | "apenas_registrar"
  >("consultor");
  const [newPrioridades, setNewPrioridades] = useState<PrioridadeFila[]>([]);
  const [observacaoRecepcao, setObservacaoRecepcao] = useState("");
  const [submittingNew, setSubmittingNew] = useState(false);
  const [fieldErrorKey, setFieldErrorKey] = useState<string | null>(null);

  const nomeInputRef = useRef<HTMLInputElement | null>(null);
  const cpfInputRef = useRef<HTMLInputElement | null>(null);
  const repNomeInputRef = useRef<HTMLInputElement | null>(null);

  // Feedback e cancelamento
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "info";
    text: string;
  } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<AtendimentoDiaDTO | null>(
    null
  );
  const [cancelTipo, setCancelTipo] = useState<
    "engano" | "foi_embora" | "reagendou" | "desistiu" | "outro"
  >("foi_embora");
  const [cancelMotivo, setCancelMotivo] = useState("");
  const [canceling, setCanceling] = useState(false);

  // Cache local de clientes para busca instantanea (0ms) na Recepcao
  const [cachedClientes, setCachedClientes] = useState<CarteiraClienteDTO[]>(
    []
  );

  useEffect(() => {
    let active = true;
    void fetchJsonSafe<{ clientes?: CarteiraClienteDTO[] }>(
      "/api/clientes/carteira?limit=200",
      { cache: "no-store" }
    ).then((res) => {
      if (!active) return;
      if (res.ok && res.data?.clientes) {
        setCachedClientes(res.data.clientes);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Verifica CPF duplicado automaticamente ao completar 11 digitos no cadastro
  useEffect(() => {
    const digits = cpf.replace(/\D/g, "");
    if (!showNewForm || digits.length !== 11) {
      return;
    }
    const controller = new AbortController();
    const qs = new URLSearchParams({ q: digits, limit: "3" });
    void fetchJsonSafe<{ clientes?: CarteiraClienteDTO[] }>(
      `/api/clientes/carteira?${qs.toString()}`,
      { cache: "no-store", signal: controller.signal }
    ).then((res) => {
      if (controller.signal.aborted) return;
      const found = res.ok ? res.data?.clientes?.[0] ?? null : null;
      setDuplicateCliente(found);
    });
    return () => controller.abort();
  }, [cpf, showNewForm]);

  useEffect(() => {
    if (!cancelTarget) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setCancelTarget(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancelTarget]);

  // Para CPF completo (11 digitos), consulta o servidor em paralelo
  useEffect(() => {
    const term = searchTerm.trim();
    const termDigits = term.replace(/\D/g, "");
    if (termDigits.length !== 11) {
      return;
    }

    const controller = new AbortController();
    const qs = new URLSearchParams({ q: term, limit: "10" });
    void fetchJsonSafe<{
      clientes?: CarteiraClienteDTO[];
      error?: string;
    }>(`/api/clientes/carteira?${qs.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    }).then((res) => {
      if (controller.signal.aborted) return;
      if (res.ok && res.data?.clientes) {
        setSearchResults(res.data.clientes);
      }
    });

    return () => {
      controller.abort();
    };
  }, [searchTerm]);

  const sugestaoIdade = useMemo(
    () => suggestBeneficiosByBirthDate(dataNascimento),
    [dataNascimento]
  );

  function handleDataNascimentoChange(nextDate: string) {
    setDataNascimento(nextDate);
    const idade = calculateAgeFromIsoDate(nextDate);
    if (idade === null) return;
    if (idade < 18) {
      setPossuiRepresentante(true);
      setRepresentanteTipo("representante_legal");
    } else if (idade >= 60) {
      setNewPrioridades((prev) =>
        prev.includes("preferencial_60_mais")
          ? prev
          : [...prev, "preferencial_60_mais"]
      );
    }
  }

  const indicadoresEngajados = useMemo(
    () => indicadores.filter((ind) => ind.engajado),
    [indicadores]
  );

  const cadUnicoStatus: CadUnicoStatus = cadUnicoNaoTem
    ? "nao_possui"
    : cadUnicoNaoSabeData
      ? "possui_sem_data"
      : cadUnicoData
        ? "possui"
        : "nao_informado";

  const cadUnicoAlert = useMemo(
    () => isCadUnicoDesatualizado(cadUnicoStatus, cadUnicoData),
    [cadUnicoStatus, cadUnicoData]
  );

  const aguardando = useMemo(
    () =>
      atendimentos
        .filter((a) => a.status === "aguardando")
        .sort((a, b) => {
          const rankDiff =
            getPrioridadeSortRank(a.prioridades) -
            getPrioridadeSortRank(b.prioridades);
          if (rankDiff !== 0) return rankDiff;
          return Date.parse(a.chegou_em) - Date.parse(b.chegou_em);
        }),
    [atendimentos]
  );

  function selectClientForQuickCheckin(item: CarteiraClienteDTO) {
    setSelectedExisting(item);
    const evaluated = item.beneficios_avaliados?.find(
      (b) => b && (b as string) !== "avaliar"
    );
    const fallback =
      item.beneficio_interesse && item.beneficio_interesse !== "avaliar"
        ? item.beneficio_interesse
        : "avaliar";
    setQuickBeneficio(evaluated ?? fallback);
    const idade = calculateAgeFromIsoDate(item.data_nascimento);
    setQuickPrioridades(
      idade !== null && idade >= 60 ? ["preferencial_60_mais"] : []
    );
  }

  function togglePriority(
    current: PrioridadeFila[],
    value: PrioridadeFila,
    setter: (next: PrioridadeFila[]) => void
  ) {
    if (current.includes(value)) {
      setter(current.filter((p) => p !== value));
    } else {
      setter([...current, value]);
    }
  }

  function openNewFormPrefilled(term?: string) {
    const clean = (term ?? "").trim();
    const digits = clean.replace(/\D/g, "");
    if (clean) {
      if (digits.length >= 6 && digits.length === clean.replace(/[\s.-]/g, "").length) {
        setCpf(formatCpfInput(digits));
      } else {
        setNome(clean.toLocaleUpperCase("pt-BR"));
      }
    }
    setSelectedExisting(null);
    setShowNewForm(true);
    setTimeout(() => {
      nomeInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      nomeInputRef.current?.focus();
    }, 80);
  }

  async function handleSearchExisting(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSearchTouched(true);
    setSelectedExisting(null);
    if (!searchTerm.trim()) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    try {
      const qs = new URLSearchParams({ q: searchTerm.trim(), limit: "15" });
      const res = await fetchJsonSafe<{
        clientes?: CarteiraClienteDTO[];
        error?: string;
      }>(`/api/clientes/carteira?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) {
        setFeedback({
          tone: "error",
          text: res.data?.error ?? "Falha ao buscar clientes.",
        });
        setSearchResults([]);
        return;
      }
      setSearchResults(res.data?.clientes ?? []);
    } finally {
      setSearching(false);
    }
  }

  async function handleQuickCheckin(e: FormEvent) {
    e.preventDefault();
    if (!selectedExisting) return;
    setCheckingIn(true);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<{ error?: string }>("/api/atendimentos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cliente_id: selectedExisting.id,
          mesa_destino: quickMesa,
          beneficio_foco:
            quickBeneficio || selectedExisting.beneficio_interesse || null,
          observacao_recepcao: quickObs.trim() || null,
          prioridades: quickPrioridades,
        }),
      });

      if (!res.ok) {
        setFeedback({
          tone: "error",
          text: res.data?.error ?? "Nao foi possivel registrar na fila.",
        });
        return;
      }

      setFeedback({
        tone: "success",
        text: `${selectedExisting.nome_completo} entrou na fila de ${getMesaLabel(quickMesa)}.`,
      });
      setSelectedExisting(null);
      setQuickObs("");
      setQuickPrioridades([]);
      setQuickBeneficio("avaliar");
      setSearchTerm("");
      setSearchResults([]);
      setSearchTouched(false);
      await onRefreshAtendimentos();
    } finally {
      setCheckingIn(false);
    }
  }

  async function handleCreateIndicadorRapido() {
    if (novoIndicadorNome.trim().length < 2) {
      setFeedback({
        tone: "error",
        text: "Informe ao menos 2 caracteres para o nome do indicador.",
      });
      return;
    }
    setCriandoIndicador(true);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<{
        indicador?: IndicadorDTO;
        error?: string;
      }>("/api/indicadores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome: novoIndicadorNome.trim(),
          engajado: novoIndicadorEngajado,
        }),
      });

      if (!res.ok || !res.data?.indicador) {
        setFeedback({
          tone: "error",
          text: res.data?.error ?? "Nao foi possivel cadastrar o indicador.",
        });
        return;
      }

      await onRefreshIndicadores();
      setIndicadorModo("fixo");
      setIndicadorId(res.data.indicador.id);
      setNovoIndicadorNome("");
      setShowNovoIndicador(false);
      setFeedback({
        tone: "success",
        text: `Indicador "${res.data.indicador.nome}" cadastrado e selecionado.`,
      });
    } finally {
      setCriandoIndicador(false);
    }
  }

  async function handleCreateClienteAndCheckin(e: FormEvent) {
    e.preventDefault();
    setFieldErrorKey(null);
    setFeedback(null);

    if (nome.trim().length < 3) {
      setFieldErrorKey("nome");
      setFeedback({
        tone: "error",
        text: "Informe o nome completo do cliente (mínimo 3 caracteres).",
      });
      nomeInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      nomeInputRef.current?.focus();
      return;
    }

    if (cpf.replace(/\D/g, "").length !== 11) {
      setFieldErrorKey("cpf");
      setFeedback({
        tone: "error",
        text: "Informe os 11 dígitos do CPF do cliente.",
      });
      cpfInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      cpfInputRef.current?.focus();
      return;
    }

    if (possuiRepresentante && representanteNome.trim().length < 3) {
      setFieldErrorKey("representante_nome");
      setFeedback({
        tone: "error",
        text: "Informe o nome do Representante Legal ou Curador.",
      });
      repNomeInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      repNomeInputRef.current?.focus();
      return;
    }

    setSubmittingNew(true);

    try {
      const cidsSecundarios = parseCidsList(cidsSecundariosRaw);
      const createRes = await fetchJsonSafe<{
        cliente?: CarteiraClienteDTO;
        code?: string;
        error?: string;
      }>("/api/clientes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome_completo: normalizeUpperName(nome),
          cpf,
          data_nascimento: dataNascimento || null,
          telefone: telefone.trim() || null,
          telefone_tipo: telefoneTipo,
          telefones_adicionais: telefonesAdicionais.filter(
            (t) => t.numero.replace(/\D/g, "").length >= 8
          ),
          cadunico_status: cadUnicoStatus,
          cadunico_ultima_atualizacao:
            cadUnicoStatus === "possui" ? cadUnicoData || null : null,
          sem_indicador: indicadorModo === "nenhum",
          indicador_id: indicadorModo === "fixo" ? indicadorId || null : null,
          indicador_avulso:
            indicadorModo === "avulso" ? indicadorAvulso.trim() || null : null,
          cid_principal: cidPrincipal.trim() || null,
          cids_secundarios: cidsSecundarios,
          beneficio_interesse: (beneficio || "avaliar") as BeneficioPrevidenciario,
          possui_representante: possuiRepresentante,
          representante_tipo: possuiRepresentante ? representanteTipo : null,
          representante_nome: possuiRepresentante
            ? normalizeUpperName(representanteNome)
            : null,
          representante_vinculo: possuiRepresentante
            ? representanteVinculo.trim() || null
            : null,
          representante_cpf:
            possuiRepresentante && representanteCpf.replace(/\D/g, "").length > 0
              ? representanteCpf
              : null,
          govbr_situacao: govbrSituacao,
          govbr_observacao: govbrObservacao.trim() || null,
        }),
      });

      if (!createRes.ok || !createRes.data?.cliente) {
        if (createRes.status === 409) {
          const digits = cpf.replace(/\D/g, "");
          const lookup = await fetchJsonSafe<{ clientes?: CarteiraClienteDTO[] }>(
            `/api/clientes/carteira?q=${digits}&limit=3`,
            { cache: "no-store" }
          );
          if (lookup.ok && lookup.data?.clientes?.[0]) {
            setDuplicateCliente(lookup.data.clientes[0]);
          }
          setFieldErrorKey("cpf");
          cpfInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        setFeedback({
          tone: "error",
          text:
            createRes.data?.error ?? "Não foi possível cadastrar o cliente.",
        });
        return;
      }

      const created = createRes.data.cliente;
      setCachedClientes((prev) => [created, ...prev]);

      if (mesaDestino === "apenas_registrar") {
        setFeedback({
          tone: "success",
          text: `Cliente ${created.nome_completo} registrado na base de clientes (sem fila de atendimento).`,
        });
      } else {
        const filaRes = await fetchJsonSafe<{ error?: string }>(
          "/api/atendimentos",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              cliente_id: created.id,
              mesa_destino: mesaDestino,
              beneficio_foco: (beneficio || null) as BeneficioPrevidenciario | null,
              observacao_recepcao: observacaoRecepcao.trim() || null,
              prioridades: newPrioridades,
            }),
          }
        );

        if (!filaRes.ok) {
          setFeedback({
            tone: "info",
            text: `Cliente ${created.nome_completo} cadastrado, mas houve erro ao incluir na fila: ${filaRes.data?.error ?? "tente novamente pela busca"}.`,
          });
          return;
        }

        setFeedback({
          tone: "success",
          text: `Cliente ${created.nome_completo} cadastrado e enviado para a fila de ${getMesaLabel(mesaDestino)}.`,
        });
      }
      setNome("");
      setCpf("");
      setDuplicateCliente(null);
      setDataNascimento("");
      setPossuiRepresentante(false);
      setRepresentanteTipo("representante_legal");
      setRepresentanteNome("");
      setRepresentanteVinculo("");
      setRepresentanteCpf("");
      setGovbrSituacao("nao_informado");
      setGovbrObservacao("");
      setTelefone("");
      setTelefoneTipo("titular");
      setTelefonesAdicionais([]);
      setBeneficio("avaliar");
      setCadUnicoNaoTem(false);
      setCadUnicoNaoSabeData(false);
      setCadUnicoData("");
      setIndicadorModo("nenhum");
      setIndicadorId("");
      setIndicadorAvulso("");
      setCidPrincipal("");
      setCidsSecundariosRaw("");
      setNewPrioridades([]);
      setObservacaoRecepcao("");
      setShowNewForm(false);
      await onRefreshAtendimentos();
    } finally {
      setSubmittingNew(false);
    }
  }

  async function handleConfirmCancel(e: FormEvent) {
    e.preventDefault();
    if (!cancelTarget) return;

    const isEngano = cancelTipo === "engano";
    const motivoLimpo = cancelMotivo.trim();
    if (!isEngano && motivoLimpo.length < 3) {
      setFeedback({
        tone: "error",
        text: "Informe o motivo da saida (minimo de 3 caracteres).",
      });
      return;
    }

    const labelByTipo: Record<typeof cancelTipo, string> = {
      engano: "Colocado por engano na fila",
      foi_embora: "Cliente foi embora / saiu antes do atendimento",
      reagendou: "Cliente reagendou / retornara outro dia",
      desistiu: "Cliente desistiu do atendimento",
      outro: "Removido da fila",
    };

    const motivoFinal = isEngano
      ? labelByTipo.engano
      : `${labelByTipo[cancelTipo]}: ${motivoLimpo}`;

    setCanceling(true);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<{ error?: string }>(
        `/api/atendimentos/${cancelTarget.id}/cancelar`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ motivo: motivoFinal }),
        }
      );
      if (!res.ok) {
        setFeedback({
          tone: "error",
          text: res.data?.error ?? "Nao foi possivel cancelar o atendimento.",
        });
        return;
      }

      // Quando nao for "por engano", registra o motivo na timeline de registros do cliente
      if (!isEngano) {
        await fetchJsonSafe(`/api/clientes/${cancelTarget.cliente_id}/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mensagem: `[Recepcao] ${motivoFinal}`,
            tipo_evento: "atendimento_cliente",
            tag_atendimento: "geral",
            fixada: false,
          }),
        });
      }

      setCancelTarget(null);
      setCancelTipo("foi_embora");
      setCancelMotivo("");
      setFeedback({
        tone: "info",
        text: isEngano
          ? `${cancelTarget.cliente_nome} removido da fila (sem registro no historico).`
          : `${cancelTarget.cliente_nome} removido da fila e motivo registrado no historico.`,
      });
      await onRefreshAtendimentos();
    } finally {
      setCanceling(false);
    }
  }

  return (
    <div className="space-y-6">
      <FloatingToast
        toast={feedback}
        onDismiss={() => setFeedback(null)}
      />
      {feedback && feedback.tone === "error" ? (
        <Alert tone="error" role="alert">
          {feedback.text}
        </Alert>
      ) : null}

      <div className="space-y-5">
        {/* Bloco 1 (Topo): Busca rapida + Cadastro */}
        <div className="space-y-4">
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  1. Buscar cliente já cadastrado
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Busque por nome, CPF completo, telefone ou nome/CPF do representante para check-in em 1 clique.
                </p>
              </div>
              <Button
                type="button"
                variant={showNewForm ? "secondary" : "primary"}
                size="sm"
                onClick={() => {
                  setShowNewForm((prev) => !prev);
                  setSelectedExisting(null);
                }}
              >
                {showNewForm ? "Fechar cadastro" : "+ Novo Cliente"}
              </Button>
            </div>

            <form
              onSubmit={handleSearchExisting}
              className="mt-4 flex flex-col gap-2 sm:flex-row"
            >
              <Input
                value={searchTerm}
                onChange={(e) => {
                  const v = e.target.value;
                  setSearchTerm(v);
                  const term = v.trim();
                  if (term.length < 2) {
                    setSearchResults([]);
                    setSearchTouched(false);
                  } else {
                    const termLower = term.toLocaleLowerCase("pt-BR");
                    const termDigits = term.replace(/\D/g, "");
                    setSearchResults(
                      cachedClientes
                        .filter((cl) => {
                          const nomeMatch = cl.nome_completo
                            .toLocaleLowerCase("pt-BR")
                            .includes(termLower);
                          const repMatch = (cl.representante_nome ?? "")
                            .toLocaleLowerCase("pt-BR")
                            .includes(termLower);
                          const telDigits = (cl.telefone ?? "").replace(
                            /\D/g,
                            ""
                          );
                          const telMatch =
                            termDigits.length >= 3 &&
                            telDigits.includes(termDigits);
                          const cpfMaskMatch =
                            cl.cpf_mascarado.includes(term) ||
                            (cl.representante_cpf_mascarado ?? "").includes(
                              term
                            );
                          return nomeMatch || repMatch || telMatch || cpfMaskMatch;
                        })
                        .slice(0, 12)
                    );
                    setSearchTouched(true);
                  }
                }}
                placeholder="Digite o nome ou CPF completo (sugestoes aparecem ao digitar)..."
                className="flex-1"
              />
              <Button type="submit" variant="secondary" disabled={searching}>
                {searching ? "Buscando..." : "Buscar"}
              </Button>
            </form>

            {searchTouched && !searching ? (
              <div className="mt-3 space-y-2">
                {searchResults.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--surface-muted)]/50 px-3 py-2.5 text-xs text-[var(--text-muted)]">
                    <span>Nenhum cliente encontrado para esta busca.</span>
                    <button
                      type="button"
                      onClick={() => openNewFormPrefilled(searchTerm)}
                      className="font-semibold text-[var(--brand-text)] hover:underline"
                    >
                      Cadastrar novo cliente com &ldquo;{searchTerm.trim()}&rdquo;
                    </button>
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)]">
                    {searchResults.map((item) => {
                      const isSelected = selectedExisting?.id === item.id;
                      return (
                        <li
                          key={item.id}
                          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs transition ${
                            isSelected ? "bg-[var(--brand-soft)]" : ""
                          }`}
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="font-semibold text-[var(--text-primary)]">
                                {item.nome_completo}
                              </p>
                              {item.ultima_etapa_desfecho ? (
                                <Badge
                                  tone={
                                    getEtapaDesfechoMeta(
                                      item.ultima_etapa_desfecho
                                    )?.tone ?? "neutral"
                                  }
                                >
                                  Última etapa:{" "}
                                  {getEtapaDesfechoMeta(
                                    item.ultima_etapa_desfecho
                                  )?.shortLabel ?? item.ultima_etapa_desfecho}
                                </Badge>
                              ) : null}
                            </div>
                            <p className="text-[var(--text-muted)]">
                              CPF: {item.cpf_mascarado}
                              {item.telefone ? ` · Tel: ${item.telefone}` : ""}
                              {item.representante_nome
                                ? ` · ${getRepresentanteTipoLabel(item.representante_tipo)}: ${item.representante_nome}`
                                : ""}
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant={isSelected ? "primary" : "secondary"}
                            onClick={() => selectClientForQuickCheckin(item)}
                          >
                            {isSelected ? "Selecionado" : "Colocar na fila"}
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : null}

            {selectedExisting ? (
              <form
                onSubmit={handleQuickCheckin}
                className="mt-4 space-y-3 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-muted)]/60 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      Check-in rápido: {selectedExisting.nome_completo}
                    </p>
                    {selectedExisting.ultima_etapa_desfecho ? (
                      <Badge
                        tone={
                          getEtapaDesfechoMeta(
                            selectedExisting.ultima_etapa_desfecho
                          )?.tone ?? "neutral"
                        }
                      >
                        Última etapa:{" "}
                        {getEtapaDesfechoMeta(
                          selectedExisting.ultima_etapa_desfecho
                        )?.shortLabel ?? selectedExisting.ultima_etapa_desfecho}
                      </Badge>
                    ) : null}
                    {selectedExisting.govbr_situacao &&
                    selectedExisting.govbr_situacao !== "nao_informado" &&
                    selectedExisting.govbr_situacao !== "senha_informada" ? (
                      <Badge tone="warning">
                        Gov.br:{" "}
                        {getGovBrSituacaoLabel(selectedExisting.govbr_situacao)}
                      </Badge>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedExisting(null)}
                    className="text-xs text-[var(--text-muted)] hover:underline"
                  >
                    Cancelar
                  </button>
                </div>
                {selectedExisting.possui_representante &&
                selectedExisting.representante_nome ? (
                  <p className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <IconUserCheck className="h-3.5 w-3.5 text-[var(--brand-text)]" />
                    <span>
                      {getRepresentanteTipoLabel(
                        selectedExisting.representante_tipo
                      )}
                      : <strong>{selectedExisting.representante_nome}</strong>
                      {selectedExisting.representante_vinculo
                        ? ` (${selectedExisting.representante_vinculo})`
                        : ""}
                    </span>
                  </p>
                ) : null}
                <div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                    <IconFlag className="h-3.5 w-3.5" />
                    <span>Prioridade e manejo (opcional — vazio = Normal)</span>
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {PRIORIDADES_FILA.map((p) => {
                      const active = quickPrioridades.includes(p.value);
                      return (
                        <button
                          key={p.value}
                          type="button"
                          onClick={() =>
                            togglePriority(
                              quickPrioridades,
                              p.value,
                              setQuickPrioridades
                            )
                          }
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                            active
                              ? p.nivel === "urgente"
                                ? "border-red-500 bg-red-600 text-white"
                                : "border-amber-500 bg-amber-600 text-white"
                              : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <FieldLabel htmlFor="quick-mesa">Mesa de destino</FieldLabel>
                    <Select
                      id="quick-mesa"
                      value={quickMesa}
                      onChange={(e) =>
                        setQuickMesa(e.target.value as MesaAtendimento)
                      }
                      className="mt-1"
                    >
                      {MESAS_ATENDIMENTO.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <FieldLabel htmlFor="quick-beneficio">
                      Tipo de beneficio
                    </FieldLabel>
                    <Select
                      id="quick-beneficio"
                      value={quickBeneficio}
                      onChange={(e) => setQuickBeneficio(e.target.value)}
                      className="mt-1"
                    >
                      {BENEFICIOS_PREVIDENCIARIOS.map((b) => (
                        <option key={b.value} value={b.value}>
                          {b.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
                <div>
                  <FieldLabel htmlFor="quick-obs">
                    Observacao da recepcao (sera salva no historico de mensagens
                    do cliente)
                  </FieldLabel>
                  <div className="mt-1">
                    <RichMessageEditor
                      id="quick-obs"
                      rows={3}
                      value={quickObs}
                      onChange={setQuickObs}
                      placeholder="Elabore observacoes, checklist de documentos trazidos, recados para o comercial..."
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" disabled={checkingIn}>
                    {checkingIn
                      ? "Enviando..."
                      : "Confirmar entrada na fila"}
                  </Button>
                </div>
              </form>
            ) : null}
          </Card>

          {showNewForm ? (
            <Card className="p-5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Cadastro de Novo Cliente + Entrada na Fila
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                O CPF e validado automaticamente com mascara.
              </p>

              <form
                onSubmit={handleCreateClienteAndCheckin}
                className="mt-4 space-y-4"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <FieldLabel htmlFor="novo-nome">
                      Nome completo *
                    </FieldLabel>
                    <Input
                      ref={nomeInputRef}
                      id="novo-nome"
                      required
                      value={nome}
                      onChange={(e) => {
                        setNome(e.target.value.toLocaleUpperCase("pt-BR"));
                        if (fieldErrorKey === "nome") setFieldErrorKey(null);
                      }}
                      placeholder="EX: MARIA APARECIDA DOS SANTOS"
                      className={`mt-1 uppercase ${
                        fieldErrorKey === "nome"
                          ? "border-red-500 ring-2 ring-red-500/20"
                          : ""
                      }`}
                    />
                  </div>

                  <div>
                    <FieldLabel htmlFor="novo-cpf">CPF *</FieldLabel>
                    <Input
                      ref={cpfInputRef}
                      id="novo-cpf"
                      required
                      inputMode="numeric"
                      maxLength={14}
                      value={cpf}
                      onChange={(e) => {
                        const formatted = formatCpfInput(e.target.value);
                        setCpf(formatted);
                        if (formatted.replace(/\D/g, "").length !== 11) {
                          setDuplicateCliente(null);
                        }
                        if (fieldErrorKey === "cpf") setFieldErrorKey(null);
                      }}
                      placeholder="000.000.000-00"
                      className={`mt-1 font-mono ${
                        fieldErrorKey === "cpf"
                          ? "border-red-500 ring-2 ring-red-500/20"
                          : ""
                      }`}
                    />
                  </div>

                  <div>
                    <FieldLabel htmlFor="novo-nasc">
                      Data de nascimento
                    </FieldLabel>
                    <Input
                      id="novo-nasc"
                      type="date"
                      value={dataNascimento}
                      onChange={(e) =>
                        handleDataNascimentoChange(e.target.value)
                      }
                      className="mt-1"
                    />
                  </div>
                </div>

                {duplicateCliente ? (
                  <Alert tone="warning" className="text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold">
                          CPF já cadastrado: {duplicateCliente.nome_completo}
                        </p>
                        <p className="mt-0.5 opacity-90">
                          Evite duplicidade usando os atalhos diretos ao lado.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setShowNewForm(false);
                            setDuplicateCliente(null);
                            selectClientForQuickCheckin(duplicateCliente);
                          }}
                        >
                          Colocar na fila agora
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            onOpenClientDrawer(duplicateCliente.id, "ficha")
                          }
                        >
                          Abrir Registros
                        </Button>
                      </div>
                    </div>
                  </Alert>
                ) : null}

                {sugestaoIdade.idade !== null && sugestaoIdade.idade < 18 ? (
                  <Alert tone="info" className="text-xs">
                    Cliente menor de 18 anos ({sugestaoIdade.idade} anos). O
                    bloco de <strong>Representante Legal</strong> abaixo foi
                    ativado automaticamente.
                  </Alert>
                ) : null}

                {sugestaoIdade.idade !== null && sugestaoIdade.idade >= 60 ? (
                  <Alert tone="info" className="text-xs">
                    Cliente com {sugestaoIdade.idade} anos — prioridade{" "}
                    <strong>60+ Preferencial</strong> pré-selecionada para a
                    fila (você pode ajustar abaixo).
                  </Alert>
                ) : null}

                {sugestaoIdade.idade !== null ? (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--brand-soft)]/60 p-3">
                    <p className="text-xs font-semibold text-[var(--brand-text)]">
                      Idade calculada: {sugestaoIdade.idade} anos — Possiveis
                      beneficios (sugestao visual, clique para selecionar):
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {sugestaoIdade.sugestoes.map((sug) => (
                        <button
                          key={sug.beneficio}
                          type="button"
                          onClick={() => setBeneficio(sug.beneficio)}
                          title={sug.motivo}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                            beneficio === sug.beneficio
                              ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                              : "border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--brand-primary)]"
                          }`}
                        >
                          {sug.titulo}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Telefones formatados + botao '+' para adicionais */}
                <div className="space-y-2.5">
                  <div className="grid gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-6">
                      <FieldLabel htmlFor="novo-tel">
                        Telefone principal
                      </FieldLabel>
                      <Input
                        id="novo-tel"
                        inputMode="tel"
                        maxLength={15}
                        value={telefone}
                        onChange={(e) =>
                          setTelefone(formatPhoneInput(e.target.value))
                        }
                        placeholder="(11) 99999-9999"
                        className="mt-1 font-mono"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <FieldLabel htmlFor="novo-tel-tipo">
                        Titularidade
                      </FieldLabel>
                      <Select
                        id="novo-tel-tipo"
                        value={telefoneTipo}
                        onChange={(e) =>
                          setTelefoneTipo(e.target.value as TelefoneTipo)
                        }
                        className="mt-1"
                      >
                        <option value="titular">Titular</option>
                        <option value="acompanhante">Acompanhante</option>
                      </Select>
                    </div>
                    <div className="flex items-end sm:col-span-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        title="Adicionar outro telefone"
                        disabled={telefonesAdicionais.length >= 10}
                        onClick={() =>
                          setTelefonesAdicionais((prev) => [
                            ...prev,
                            {
                              numero: "",
                              tipo: "acompanhante",
                              nome: "",
                              vinculo: "",
                            },
                          ])
                        }
                        className="w-full"
                      >
                        + Tel
                      </Button>
                    </div>
                  </div>

                  {telefonesAdicionais.map((extra, idx) => (
                    <div
                      key={idx}
                      className="grid gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)]/40 p-2.5 sm:grid-cols-12"
                    >
                      <div className="sm:col-span-4">
                        <Input
                          inputMode="tel"
                          maxLength={15}
                          value={extra.numero}
                          onChange={(e) => {
                            const formatted = formatPhoneInput(e.target.value);
                            setTelefonesAdicionais((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, numero: formatted } : item
                              )
                            );
                          }}
                          placeholder="(11) 98888-8888"
                          className="font-mono text-xs"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Select
                          value={extra.tipo}
                          onChange={(e) => {
                            const nextTipo = e.target.value as TelefoneTipo;
                            setTelefonesAdicionais((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, tipo: nextTipo } : item
                              )
                            );
                          }}
                          className="text-xs"
                        >
                          <option value="titular">Titular</option>
                          <option value="acompanhante">Acompanhante</option>
                        </Select>
                      </div>
                      <div className="sm:col-span-3">
                        <Input
                          value={extra.nome ?? ""}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTelefonesAdicionais((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, nome: val } : item
                              )
                            );
                          }}
                          placeholder="Nome / Vinculo"
                          className="text-xs"
                        />
                      </div>
                      <div className="flex items-center justify-end sm:col-span-2">
                        <button
                          type="button"
                          onClick={() =>
                            setTelefonesAdicionais((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          className="text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                        >
                          Remover
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <FieldLabel htmlFor="novo-beneficio">
                      Tipo de beneficio
                    </FieldLabel>
                    <Select
                      id="novo-beneficio"
                      value={beneficio}
                      onChange={(e) => setBeneficio(e.target.value)}
                      className="mt-1"
                    >
                      {BENEFICIOS_PREVIDENCIARIOS.map((b) => (
                        <option key={b.value} value={b.value}>
                          {b.label}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div>
                    <FieldLabel htmlFor="novo-mesa">
                      Mesa de atendimento *
                    </FieldLabel>
                    <Select
                      id="novo-mesa"
                      value={mesaDestino}
                      onChange={(e) =>
                        setMesaDestino(
                          e.target.value as
                            | MesaAtendimento
                            | "apenas_registrar"
                        )
                      }
                      className="mt-1"
                    >
                      <option value="apenas_registrar">
                        Apenas registrar cliente (sem fila)
                      </option>
                      {MESAS_ATENDIMENTO.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                {/* Cadastro Unico: Data direta + 2 checkboxes */}
                <div className="space-y-2.5 rounded-lg border border-[var(--border-subtle)] p-3">
                  <div>
                    <FieldLabel htmlFor="novo-cadunico-data">
                      Ultima atualizacao do Cadastro Unico (CadUnico)
                    </FieldLabel>
                    <Input
                      id="novo-cadunico-data"
                      type="date"
                      disabled={cadUnicoNaoTem || cadUnicoNaoSabeData}
                      value={cadUnicoData}
                      onChange={(e) => setCadUnicoData(e.target.value)}
                      className="mt-1 disabled:opacity-50"
                    />
                  </div>
                  <div className="flex flex-wrap gap-4 text-xs text-[var(--text-secondary)]">
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={cadUnicoNaoTem}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setCadUnicoNaoTem(checked);
                          if (checked) {
                            setCadUnicoNaoSabeData(false);
                            setCadUnicoData("");
                          }
                        }}
                        className="h-4 w-4 rounded border-[var(--border-strong)]"
                      />
                      <span>Nao tem Cadastro Unico</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={cadUnicoNaoSabeData}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setCadUnicoNaoSabeData(checked);
                          if (checked) {
                            setCadUnicoNaoTem(false);
                            setCadUnicoData("");
                          }
                        }}
                        className="h-4 w-4 rounded border-[var(--border-strong)]"
                      />
                      <span>Nao sabe a data da ultima atualizacao</span>
                    </label>
                  </div>
                </div>

                {cadUnicoAlert ? (
                  <Alert tone="warning" className="text-xs">
                    CadUnico atualizado ha mais de 24 meses. Recomenda-se
                    orientar atualizacao no CRAS antes do protocolo BPC.
                  </Alert>
                ) : null}

                {/* Representante Legal ou Curador (opcional; abre automaticamente para menores de 18) */}
                <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] p-3">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={possuiRepresentante}
                      onChange={(e) =>
                        setPossuiRepresentante(e.target.checked)
                      }
                      className="h-4 w-4 rounded border-[var(--border-strong)]"
                    />
                    <IconUserCheck className="h-4 w-4 text-[var(--brand-text)]" />
                    <span>
                      Cliente possui Representante Legal ou Curador (assinatura
                      de contrato)
                    </span>
                  </label>

                  {possuiRepresentante ? (
                    <div className="grid gap-3 pt-1 sm:grid-cols-2">
                      <div>
                        <FieldLabel htmlFor="novo-rep-tipo">
                          Tipo de vínculo
                        </FieldLabel>
                        <Select
                          id="novo-rep-tipo"
                          value={representanteTipo}
                          onChange={(e) =>
                            setRepresentanteTipo(
                              e.target.value as RepresentanteTipo
                            )
                          }
                          className="mt-1"
                        >
                          {REPRESENTANTE_TIPOS.map((rt) => (
                            <option key={rt.value} value={rt.value}>
                              {rt.label}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div>
                        <FieldLabel htmlFor="novo-rep-vinculo">
                          Parentesco / Vínculo (opcional)
                        </FieldLabel>
                        <Input
                          id="novo-rep-vinculo"
                          value={representanteVinculo}
                          onChange={(e) =>
                            setRepresentanteVinculo(e.target.value)
                          }
                          placeholder="Ex: Mãe, Pai, Filho, Cônjuge"
                          className="mt-1"
                        />
                      </div>
                      <div>
                        <FieldLabel htmlFor="novo-rep-nome">
                          Nome do Representante / Curador *
                        </FieldLabel>
                        <Input
                          ref={repNomeInputRef}
                          id="novo-rep-nome"
                          required={possuiRepresentante}
                          value={representanteNome}
                          onChange={(e) => {
                            setRepresentanteNome(
                              e.target.value.toLocaleUpperCase("pt-BR")
                            );
                            if (fieldErrorKey === "representante_nome") {
                              setFieldErrorKey(null);
                            }
                          }}
                          placeholder="NOME COMPLETO DO REPRESENTANTE"
                          className={`mt-1 uppercase ${
                            fieldErrorKey === "representante_nome"
                              ? "border-red-500 ring-2 ring-red-500/20"
                              : ""
                          }`}
                        />
                      </div>
                      <div>
                        <FieldLabel htmlFor="novo-rep-cpf">
                          CPF do Representante (opcional — protegido por MFA)
                        </FieldLabel>
                        <Input
                          id="novo-rep-cpf"
                          inputMode="numeric"
                          maxLength={14}
                          value={representanteCpf}
                          onChange={(e) =>
                            setRepresentanteCpf(formatCpfInput(e.target.value))
                          }
                          placeholder="000.000.000-00"
                          className="mt-1 font-mono"
                        />
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Situacao do Meu INSS / Gov.br (bloco recolhivel — sem senha na recepcao) */}
                <details className="rounded-lg border border-[var(--border-subtle)] p-3">
                  <summary className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
                    <IconKey className="h-3.5 w-3.5 text-[var(--brand-text)]" />
                    <span>
                      Acesso Meu INSS / Gov.br (situação e observação — opcional)
                    </span>
                  </summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div>
                      <FieldLabel htmlFor="novo-gov-sit">
                        Situação do acesso Gov.br
                      </FieldLabel>
                      <Select
                        id="novo-gov-sit"
                        value={govbrSituacao}
                        onChange={(e) =>
                          setGovbrSituacao(e.target.value as GovBrSituacao)
                        }
                        className="mt-1"
                      >
                        {GOVBR_SITUACOES.map((sit) => (
                          <option key={sit.value} value={sit.value}>
                            {sit.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <FieldLabel htmlFor="novo-gov-obs">
                        Observação de acesso (não digite senhas aqui)
                      </FieldLabel>
                      <Input
                        id="novo-gov-obs"
                        value={govbrObservacao}
                        onChange={(e) => setGovbrObservacao(e.target.value)}
                        placeholder="Ex: Código SMS vai para o celular da filha"
                        className="mt-1"
                      />
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                    Por segurança (LGPD), a senha Gov.br deve ser cadastrada
                    apenas no cofre criptografado em Registros (com MFA).
                  </p>
                </details>

                {mesaDestino !== "apenas_registrar" ? (
                  <div className="rounded-lg border border-[var(--border-subtle)] p-3">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                      <IconFlag className="h-3.5 w-3.5" />
                      <span>Prioridade e manejo na fila (opcional — vazio = Normal)</span>
                    </span>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {PRIORIDADES_FILA.map((p) => {
                        const active = newPrioridades.includes(p.value);
                        return (
                          <button
                            key={p.value}
                            type="button"
                            onClick={() =>
                              togglePriority(
                                newPrioridades,
                                p.value,
                                setNewPrioridades
                              )
                            }
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                              active
                                ? p.nivel === "urgente"
                                  ? "border-red-500 bg-red-600 text-white"
                                  : "border-amber-500 bg-amber-600 text-white"
                                : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                            }`}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {/* Indicador */}
                <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      Indicador (quem indicou)
                    </span>
                    <div className="flex gap-2 text-xs">
                      {(["nenhum", "fixo", "avulso"] as const).map((modo) => (
                        <button
                          key={modo}
                          type="button"
                          onClick={() => setIndicadorModo(modo)}
                          className={`rounded-md px-2.5 py-1 font-medium transition ${
                            indicadorModo === modo
                              ? "bg-[var(--brand-soft)] text-[var(--brand-text)]"
                              : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {modo === "nenhum"
                            ? "Sem indicador"
                            : modo === "fixo"
                              ? "Fixo do escritorio"
                              : "Avulso"}
                        </button>
                      ))}
                    </div>
                  </div>

                  {indicadorModo === "fixo" ? (
                    <div className="space-y-2">
                      {indicadoresEngajados.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                            <IconStar className="h-3 w-3 text-amber-500" />
                            <span>Engajados:</span>
                          </span>
                          {indicadoresEngajados.map((ind) => (
                            <button
                              key={ind.id}
                              type="button"
                              onClick={() => setIndicadorId(ind.id)}
                              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                                indicadorId === ind.id
                                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                                  : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--brand-primary)]"
                              }`}
                            >
                              {ind.nome}
                            </button>
                          ))}
                        </div>
                      ) : null}
                      <div className="flex gap-2">
                        <Select
                          value={indicadorId}
                          onChange={(e) => setIndicadorId(e.target.value)}
                          className="flex-1"
                        >
                          <option value="">
                            Selecione um indicador fixo...
                          </option>
                          {indicadores.map((ind) => (
                            <option key={ind.id} value={ind.id}>
                              {ind.nome}
                              {ind.engajado ? " (Engajado)" : ""}
                            </option>
                          ))}
                        </Select>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setShowNovoIndicador((v) => !v)}
                        >
                          + Novo
                        </Button>
                      </div>

                      {showNovoIndicador ? (
                        <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)]/40 p-2.5">
                          <div className="flex gap-2">
                            <Input
                              value={novoIndicadorNome}
                              onChange={(e) =>
                                setNovoIndicadorNome(e.target.value)
                              }
                              placeholder="Nome do novo indicador fixo"
                              className="flex-1"
                            />
                            <Button
                              type="button"
                              size="sm"
                              disabled={criandoIndicador}
                              onClick={() => void handleCreateIndicadorRapido()}
                            >
                              {criandoIndicador ? "Salvando..." : "Salvar"}
                            </Button>
                          </div>
                          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                            <input
                              type="checkbox"
                              checked={novoIndicadorEngajado}
                              onChange={(e) =>
                                setNovoIndicadorEngajado(e.target.checked)
                              }
                              className="h-3.5 w-3.5 rounded border-[var(--border-strong)]"
                            />
                            <span>Marcar como indicador engajado (atalho rápido)</span>
                          </label>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {indicadorModo === "avulso" ? (
                    <Input
                      value={indicadorAvulso}
                      onChange={(e) => setIndicadorAvulso(e.target.value)}
                      placeholder="Nome de quem indicou (nao cadastrado)"
                    />
                  ) : null}
                </div>

                {/* CID-10 (opcional) */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <FieldLabel htmlFor="novo-cid-p">
                      CID-10 Principal (opcional)
                    </FieldLabel>
                    <Input
                      id="novo-cid-p"
                      value={cidPrincipal}
                      onChange={(e) =>
                        setCidPrincipal(e.target.value.toUpperCase())
                      }
                      placeholder="Ex: M54.5"
                      className="mt-1 font-mono uppercase"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="novo-cid-s">
                      CIDs Secundarios (separados por virgula)
                    </FieldLabel>
                    <Input
                      id="novo-cid-s"
                      value={cidsSecundariosRaw}
                      onChange={(e) =>
                        setCidsSecundariosRaw(e.target.value.toUpperCase())
                      }
                      placeholder="Ex: I10, F32.1"
                      className="mt-1 font-mono uppercase"
                    />
                  </div>
                </div>

                <div>
                  <FieldLabel htmlFor="novo-obs-rec">
                    Observacao da recepcao (sera salva no historico de mensagens
                    do cliente)
                  </FieldLabel>
                  <div className="mt-1">
                    <RichMessageEditor
                      id="novo-obs-rec"
                      rows={4}
                      value={observacaoRecepcao}
                      onChange={setObservacaoRecepcao}
                      placeholder="Elabore observacoes, checklist de documentos, negrito (**texto**), listas..."
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setShowNewForm(false)}
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={submittingNew}>
                    {submittingNew
                      ? "Salvando..."
                      : mesaDestino === "apenas_registrar"
                        ? "Apenas registrar cliente"
                        : "Cadastrar e colocar na fila"}
                  </Button>
                </div>
              </form>
            </Card>
          ) : null}
        </div>

        {/* Bloco 2 (Abaixo, largura total): Fila de espera em tempo real */}
        <div>
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Aguardando na Recepção ({aguardando.length})
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Ordenação automática (Urgentes, 60+ Preferencial e ordem de
                  chegada). Clique no ícone de mensagem para abrir os Registros.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onGoToComercial}
              >
                Abrir Atendimento
              </Button>
            </div>

            {aguardando.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-muted)]">
                Nenhum cliente aguardando na recepcao no momento.
              </div>
            ) : (
              <div className="mt-4 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
                {aguardando.map((item, idx) => {
                  const idade = calculateAgeFromIsoDate(
                    item.cliente_data_nascimento
                  );
                  const hasObs = Boolean(item.observacao_recepcao?.trim());
                  const nivelPrio = getPrioridadeNivel(item.prioridades);
                  const prioBorder =
                    nivelPrio === "urgente"
                      ? "border-l-4 border-l-red-500"
                      : nivelPrio === "preferencial"
                        ? "border-l-4 border-l-amber-500"
                        : "";
                  const waUrl = buildWhatsAppUrl(item.cliente_telefone);
                  const ultimaEtapaMeta = getEtapaDesfechoMeta(
                    item.ultima_etapa_cliente
                  );

                  return (
                    <div
                      key={item.id}
                      className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm transition hover:bg-[var(--surface-muted)]/50 ${prioBorder}`}
                    >
                      <div className="min-w-[220px] flex-1">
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
                        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
                          <span className="font-mono">
                            {cpfMap?.[item.cliente_id] ??
                              item.cliente_cpf_mascarado}
                          </span>
                          {item.cliente_telefone ? (
                            <>
                              <span>· {item.cliente_telefone}</span>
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
                            </>
                          ) : null}
                          {item.cliente_indicador_nome
                            ? `· Ind.: ${item.cliente_indicador_nome}`
                            : ""}
                          {item.possui_representante && item.representante_nome
                            ? `· Rep.: ${item.representante_nome}`
                            : ""}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="neutral">
                          {getMesaLabel(item.mesa_destino)}
                        </Badge>
                        {item.beneficio_foco ||
                        item.cliente_beneficio_interesse ? (
                          <Badge tone="brand">
                            {getBeneficioShortLabel(
                              item.beneficio_foco ??
                                item.cliente_beneficio_interesse
                            )}
                          </Badge>
                        ) : null}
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
                          aria-label={`Abrir atualizacoes de ${item.cliente_nome}`}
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

                        <button
                          type="button"
                          onClick={() => {
                            setCancelTarget(item);
                            setCancelTipo("foi_embora");
                            setCancelMotivo("");
                          }}
                          title="Remover cliente da fila"
                          aria-label={`Remover ${item.cliente_nome} da fila`}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-600 transition hover:border-red-500/60 hover:bg-red-500/20 dark:text-red-400"
                        >
                          <svg
                            viewBox="0 0 20 20"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={1.75}
                            className="h-3.5 w-3.5 shrink-0"
                            aria-hidden="true"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M6.5 6.5l7 7m0-7l-7 7"
                            />
                          </svg>
                          <span>Remover</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Modal de cancelamento */}
      {cancelTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
        >
          <Card className="w-full max-w-md p-6">
            <h3
              id="cancel-dialog-title"
              className="text-base font-semibold text-[var(--text-primary)]"
            >
              Remover cliente da fila
            </h3>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Cliente: <strong>{cancelTarget.cliente_nome}</strong>.
            </p>
            <form onSubmit={handleConfirmCancel} className="mt-4 space-y-3">
              <div>
                <FieldLabel htmlFor="cancel-tipo">
                  Situacao da remocao *
                </FieldLabel>
                <Select
                  id="cancel-tipo"
                  value={cancelTipo}
                  onChange={(e) => {
                    const next = e.target.value as typeof cancelTipo;
                    setCancelTipo(next);
                    if (next === "engano") setCancelMotivo("");
                  }}
                  className="mt-1"
                >
                  <option value="foi_embora">Foi embora / Saiu</option>
                  <option value="engano">Colocado por engano (sem registro)</option>
                  <option value="reagendou">Reagendou / Retornara outro dia</option>
                  <option value="desistiu">Desistiu do atendimento</option>
                  <option value="outro">Outro motivo</option>
                </Select>
              </div>

              {cancelTipo !== "engano" ? (
                <div>
                  <FieldLabel htmlFor="cancel-motivo">
                    Motivo (sera salvo nos Registros do cliente) *
                  </FieldLabel>
                  <textarea
                    id="cancel-motivo"
                    required
                    minLength={3}
                    rows={3}
                    value={cancelMotivo}
                    onChange={(e) => setCancelMotivo(e.target.value)}
                    placeholder="Ex: Cliente precisou sair por causa do horario do onibus e retorna amanha."
                    className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/20"
                  />
                </div>
              ) : (
                <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)]/60 px-3 py-2 text-xs text-[var(--text-muted)]">
                  O cliente sera apenas removido da fila de hoje, sem criar
                  nenhum registro na timeline dele.
                </p>
              )}

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setCancelTarget(null)}
                >
                  Voltar
                </Button>
                <Button type="submit" variant="danger" disabled={canceling}>
                  {canceling ? "Removendo..." : "Confirmar remocao"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
