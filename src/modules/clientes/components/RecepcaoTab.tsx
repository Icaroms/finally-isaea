"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import {
  BENEFICIOS_PREVIDENCIARIOS,
  calculateAgeFromIsoDate,
  formatCpfInput,
  formatDurationMs,
  formatPhoneInput,
  getBeneficioShortLabel,
  getMesaLabel,
  isCadUnicoDesatualizado,
  MESAS_ATENDIMENTO,
  normalizeUpperName,
  parseCidsList,
  suggestBeneficiosByBirthDate,
  type BeneficioPrevidenciario,
  type CadUnicoStatus,
  type MesaAtendimento,
  type TelefoneAdicional,
  type TelefoneTipo,
} from "@/shared/previdenciario";
import { IconMessageSquare, IconX } from "@/shared/ui/icons";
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
  Input,
  Select,
} from "@/shared/ui/primitives";
import type { AtendimentoDiaDTO } from "@/modules/atendimentos/repository";
import type { IndicadorDTO } from "@/modules/indicadores/repository";
import type { ClientePublicDTO } from "@/modules/clientes/repository";

interface RecepcaoTabProps {
  atendimentos: AtendimentoDiaDTO[];
  indicadores: IndicadorDTO[];
  clockOffsetMs: number;
  nowMs: number;
  onRefreshAtendimentos: () => Promise<void>;
  onRefreshIndicadores: () => Promise<void>;
  onGoToComercial: () => void;
}

export function RecepcaoTab({
  atendimentos,
  indicadores,
  clockOffsetMs,
  nowMs,
  onRefreshAtendimentos,
  onRefreshIndicadores,
  onGoToComercial,
}: RecepcaoTabProps) {
  // Busca rapida (cliente ja cadastrado)
  const [searchTerm, setSearchTerm] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<ClientePublicDTO[]>([]);
  const [searchTouched, setSearchTouched] = useState(false);
  const [selectedExisting, setSelectedExisting] =
    useState<ClientePublicDTO | null>(null);
  const [quickMesa, setQuickMesa] = useState<MesaAtendimento>("consultor");
  const [quickBeneficio, setQuickBeneficio] = useState<string>("avaliar");
  const [quickObs, setQuickObs] = useState("");
  const [checkingIn, setCheckingIn] = useState(false);

  // Novo cliente + check-in
  const [showNewForm, setShowNewForm] = useState(false);
  const [nome, setNome] = useState("");
  const [cpf, setCpf] = useState("");
  const [dataNascimento, setDataNascimento] = useState("");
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
  const [criandoIndicador, setCriandoIndicador] = useState(false);
  const [showNovoIndicador, setShowNovoIndicador] = useState(false);
  const [cidPrincipal, setCidPrincipal] = useState("");
  const [cidsSecundariosRaw, setCidsSecundariosRaw] = useState("");
  const [mesaDestino, setMesaDestino] = useState<
    MesaAtendimento | "apenas_registrar"
  >("consultor");
  const [observacaoRecepcao, setObservacaoRecepcao] = useState("");
  const [submittingNew, setSubmittingNew] = useState(false);

  // Feedback e cancelamento
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "info";
    text: string;
  } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<AtendimentoDiaDTO | null>(
    null
  );
  const [cancelMotivo, setCancelMotivo] = useState("");
  const [canceling, setCanceling] = useState(false);
  const [noteModalItem, setNoteModalItem] =
    useState<AtendimentoDiaDTO | null>(null);

  useEffect(() => {
    if (!cancelTarget && !noteModalItem) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setCancelTarget(null);
        setNoteModalItem(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancelTarget, noteModalItem]);

  useEffect(() => {
    const term = searchTerm.trim();
    if (term.length < 2) {
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchTouched(true);
      const qs = new URLSearchParams({ q: term, limit: "10" });
      void fetchJsonSafe<{
        clientes?: ClientePublicDTO[];
        error?: string;
      }>(`/api/clientes/carteira?${qs.toString()}`, {
        cache: "no-store",
      }).then((res) => {
        if (!active) return;
        if (res.ok) {
          setSearchResults(res.data?.clientes ?? []);
        }
        setSearching(false);
      });
    }, 250);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchTerm]);

  const sugestaoIdade = useMemo(
    () => suggestBeneficiosByBirthDate(dataNascimento),
    [dataNascimento]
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
    () => atendimentos.filter((a) => a.status === "aguardando"),
    [atendimentos]
  );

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
        clientes?: ClientePublicDTO[];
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
      setQuickBeneficio("");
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
        body: JSON.stringify({ nome: novoIndicadorNome.trim() }),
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
    setSubmittingNew(true);
    setFeedback(null);

    try {
      const cidsSecundarios = parseCidsList(cidsSecundariosRaw);
      const createRes = await fetchJsonSafe<{
        cliente?: ClientePublicDTO;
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
          indicador_id: indicadorModo === "fixo" ? indicadorId || null : null,
          indicador_avulso:
            indicadorModo === "avulso" ? indicadorAvulso.trim() || null : null,
          cid_principal: cidPrincipal.trim() || null,
          cids_secundarios: cidsSecundarios,
          beneficio_interesse: (beneficio || "avaliar") as BeneficioPrevidenciario,
        }),
      });

      if (!createRes.ok || !createRes.data?.cliente) {
        setFeedback({
          tone: "error",
          text:
            createRes.data?.error ?? "Nao foi possivel cadastrar o cliente.",
        });
        return;
      }

      const created = createRes.data.cliente;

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
      setDataNascimento("");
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
    setCanceling(true);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<{ error?: string }>(
        `/api/atendimentos/${cancelTarget.id}/cancelar`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ motivo: cancelMotivo.trim() }),
        }
      );
      if (!res.ok) {
        setFeedback({
          tone: "error",
          text: res.data?.error ?? "Nao foi possivel cancelar o atendimento.",
        });
        return;
      }
      setCancelTarget(null);
      setCancelMotivo("");
      setFeedback({
        tone: "info",
        text: `Atendimento de ${cancelTarget.cliente_nome} removido da fila.`,
      });
      await onRefreshAtendimentos();
    } finally {
      setCanceling(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert
          tone={feedback.tone}
          role={feedback.tone === "error" ? "alert" : "status"}
        >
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
                  1. Buscar cliente ja cadastrado
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Busque por nome ou CPF completo (11 digitos) para check-in em
                  1 clique.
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
                  if (v.trim().length < 2) {
                    setSearchResults([]);
                    setSearchTouched(false);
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
                      onClick={() => setShowNewForm(true)}
                      className="font-semibold text-[var(--brand-text)] hover:underline"
                    >
                      Cadastrar novo cliente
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
                            <p className="font-semibold text-[var(--text-primary)]">
                              {item.nome_completo}
                            </p>
                            <p className="text-[var(--text-muted)]">
                              CPF: {item.cpf_mascarado}
                              {item.telefone ? ` · Tel: ${item.telefone}` : ""}
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant={isSelected ? "primary" : "secondary"}
                            onClick={() => {
                              setSelectedExisting(item);
                              setQuickBeneficio(
                                item.beneficio_interesse ?? "avaliar"
                              );
                            }}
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
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    Check-in rapido: {selectedExisting.nome_completo}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSelectedExisting(null)}
                    className="text-xs text-[var(--text-muted)] hover:underline"
                  >
                    Cancelar
                  </button>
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
                O nome e formatado automaticamente em CAIXA ALTA e o CPF validado
                com mascara.
              </p>

              <form
                onSubmit={handleCreateClienteAndCheckin}
                className="mt-4 space-y-4"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <FieldLabel htmlFor="novo-nome">
                      Nome completo (CAIXA ALTA) *
                    </FieldLabel>
                    <Input
                      id="novo-nome"
                      required
                      value={nome}
                      onChange={(e) =>
                        setNome(e.target.value.toLocaleUpperCase("pt-BR"))
                      }
                      placeholder="EX: MARIA APARECIDA DOS SANTOS"
                      className="mt-1 uppercase"
                    />
                  </div>

                  <div>
                    <FieldLabel htmlFor="novo-cpf">CPF *</FieldLabel>
                    <Input
                      id="novo-cpf"
                      required
                      inputMode="numeric"
                      maxLength={14}
                      value={cpf}
                      onChange={(e) => setCpf(formatCpfInput(e.target.value))}
                      placeholder="000.000.000-00"
                      className="mt-1 font-mono"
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
                      onChange={(e) => setDataNascimento(e.target.value)}
                      className="mt-1"
                    />
                  </div>
                </div>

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
                  Aguardando na Recepcao ({aguardando.length})
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Ordem de chegada (FIFO). Clique no icone de balao para ver a
                  observacao da recepcao.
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
                  const waitMs =
                    nowMs + clockOffsetMs - Date.parse(item.chegou_em);
                  const waitMin = waitMs / 60000;
                  const timerTone =
                    waitMin >= 30
                      ? "danger"
                      : waitMin >= 15
                        ? "warning"
                        : "neutral";
                  const idade = calculateAgeFromIsoDate(
                    item.cliente_data_nascimento
                  );
                  const hasObs = Boolean(item.observacao_recepcao?.trim());

                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm transition hover:bg-[var(--surface-muted)]/50"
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
                        </div>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                          {item.cliente_cpf_mascarado}
                          {item.cliente_telefone
                            ? ` · ${item.cliente_telefone}`
                            : ""}
                          {item.cliente_indicador_nome
                            ? ` · Ind.: ${item.cliente_indicador_nome}`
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
                        <Badge tone={timerTone}>
                          Espera: {formatDurationMs(waitMs)}
                        </Badge>

                        <button
                          type="button"
                          onClick={() => setNoteModalItem(item)}
                          disabled={!hasObs}
                          title={
                            hasObs
                              ? "Ver observacao da recepcao"
                              : "Sem observacao registrada"
                          }
                          aria-label={
                            hasObs
                              ? `Ver observacao de ${item.cliente_nome}`
                              : `Sem observacao para ${item.cliente_nome}`
                          }
                          className={`relative rounded-lg border p-1.5 transition ${
                            hasObs
                              ? "border-[var(--brand-primary)]/50 bg-[var(--brand-soft)] text-[var(--brand-text)] hover:bg-[var(--brand-primary)] hover:text-white"
                              : "cursor-default border-[var(--border-subtle)] text-[var(--text-muted)] opacity-45"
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
                            setCancelMotivo("");
                          }}
                          className="rounded-lg px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                        >
                          Remover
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

      {/* Modal de Observacao da Recepcao */}
      {noteModalItem ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="note-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
        >
          <Card className="w-full max-w-md p-5">
            <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h3
                  id="note-dialog-title"
                  className="text-sm font-semibold text-[var(--text-primary)]"
                >
                  Observacao da Recepcao
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {noteModalItem.cliente_nome}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNoteModalItem(null)}
                aria-label="Fechar observacao"
                className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
              >
                <IconX className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3">
              <RichMessageContent
                content={noteModalItem.observacao_recepcao ?? ""}
              />
            </div>
          </Card>
        </div>
      ) : null}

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
              Cliente: <strong>{cancelTarget.cliente_nome}</strong>. O
              cancelamento ficara registrado na trilha de auditoria.
            </p>
            <form onSubmit={handleConfirmCancel} className="mt-4 space-y-3">
              <div>
                <FieldLabel htmlFor="cancel-motivo">
                  Motivo do cancelamento *
                </FieldLabel>
                <Input
                  id="cancel-motivo"
                  required
                  minLength={3}
                  value={cancelMotivo}
                  onChange={(e) => setCancelMotivo(e.target.value)}
                  placeholder="Ex: Cliente precisou sair antes do atendimento"
                  className="mt-1"
                />
              </div>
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
