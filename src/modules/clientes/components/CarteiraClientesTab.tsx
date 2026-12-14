"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import {
  BENEFICIOS_PREVIDENCIARIOS,
  calculateAgeFromIsoDate,
  formatPhoneInput,
  getBeneficioShortLabel,
  getTagAtendimentoLabel,
  isCadUnicoDesatualizado,
  normalizeUpperName,
  parseCidsList,
  TAGS_ATENDIMENTO,
  type BeneficioPrevidenciario,
  type CadUnicoStatus,
  type TagAtendimento,
  type TelefoneAdicional,
  type TelefoneTipo,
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
  Input,
  Select,
} from "@/shared/ui/primitives";
import { IconLock, IconX } from "@/shared/ui/icons";
import type { CarteiraClienteDTO } from "@/modules/clientes/repository";
import type { IndicadorDTO } from "@/modules/indicadores/repository";
import type { ChatItemDTO } from "@/modules/chat/repository";
import type { DocumentoOperacionalDTO } from "@/modules/documentos/repository";

async function computeFileSha256Hex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const hashBuf = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface CarteiraClientesTabProps {
  indicadores: IndicadorDTO[];
}

function getTagTone(
  tag: TagAtendimento
): "brand" | "success" | "warning" | "danger" | "neutral" {
  switch (tag) {
    case "pagamento":
      return "success";
    case "acerto_financeiro":
      return "warning";
    case "exigencia_inss":
      return "danger";
    case "atendimento":
      return "brand";
    default:
      return "neutral";
  }
}

export function CarteiraClientesTab({
  indicadores,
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

  // Drag & drop state
  const [draggingMsgFile, setDraggingMsgFile] = useState(false);
  const [draggingFolderFile, setDraggingFolderFile] = useState(false);

  // Drawer selecionado
  const [selected, setSelected] = useState<CarteiraClienteDTO | null>(null);
  const [drawerTab, setDrawerTab] = useState<
    "mensagens" | "arquivos" | "ficha"
  >("mensagens");

  // Mensagens e anexos do cliente
  const [mensagens, setMensagens] = useState<ChatItemDTO[]>([]);
  const [documentos, setDocumentos] = useState<DocumentoOperacionalDTO[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [novaMensagem, setNovaMensagem] = useState("");
  const [novaTag, setNovaTag] = useState<TagAtendimento>("atendimento");
  const [anexoArquivo, setAnexoArquivo] = useState<File | null>(null);
  const [enviandoMsg, setEnviandoMsg] = useState(false);
  const [uploadingStandalone, setUploadingStandalone] = useState(false);
  const [openingDocId, setOpeningDocId] = useState<string | null>(null);
  const msgFileInputRef = useRef<HTMLInputElement | null>(null);
  const folderFileInputRef = useRef<HTMLInputElement | null>(null);

  // Cofre sensivel (CPF completo + Senha Gov.br com MFA aal2)
  const [sensivelLoading, setSensivelLoading] = useState(false);
  const [sensivelMfaRequired, setSensivelMfaRequired] = useState(false);
  const [sensivelData, setSensivelData] = useState<{
    cpf: string;
    possui_senha_gov: boolean;
    pode_ver_senha_gov: boolean;
    senha_gov: string | null;
    vault_unavailable: boolean;
  } | null>(null);
  const [novaSenhaGov, setNovaSenhaGov] = useState("");
  const [savingSenhaGov, setSavingSenhaGov] = useState(false);

  const [drawerFeedback, setDrawerFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  // Ficha editavel
  const [editNome, setEditNome] = useState("");
  const [editNasc, setEditNasc] = useState("");
  const [editTel, setEditTel] = useState("");
  const [editTelTipo, setEditTelTipo] = useState<TelefoneTipo>("titular");
  const [editTelefonesAdicionais, setEditTelefonesAdicionais] = useState<
    TelefoneAdicional[]
  >([]);
  const [editEmail, setEditEmail] = useState("");
  const [editBeneficio, setEditBeneficio] = useState("");
  const [editCadNaoTem, setEditCadNaoTem] = useState(false);
  const [editCadNaoSabeData, setEditCadNaoSabeData] = useState(false);
  const [editCadData, setEditCadData] = useState("");
  const [editIndModo, setEditIndModo] = useState<"nenhum" | "fixo" | "avulso">(
    "nenhum"
  );
  const [editIndId, setEditIndId] = useState("");
  const [editIndAvulso, setEditIndAvulso] = useState("");
  const [editCidPrincipal, setEditCidPrincipal] = useState("");
  const [editCidsSecRaw, setEditCidsSecRaw] = useState("");
  const [editObs, setEditObs] = useState("");
  const [savingFicha, setSavingFicha] = useState(false);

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

  const loadCarteira = useCallback(
    async (searchValue: string, beneficioValue: string) => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams();
        if (searchValue.trim()) qs.set("q", searchValue.trim());
        if (beneficioValue) qs.set("beneficio", beneficioValue);
        const res = await fetchJsonSafe<{
          clientes?: CarteiraClienteDTO[];
          error?: string;
        }>(`/api/clientes/carteira?${qs.toString()}`, { cache: "no-store" });

        if (!res.ok) {
          setError(res.data?.error ?? "Falha ao carregar base de clientes.");
          setClientes([]);
          return;
        }
        const list = res.data?.clientes ?? [];
        setClientes(list);
        void loadSensiveisLote(list.map((c) => c.id));
      } finally {
        setLoading(false);
      }
    },
    [loadSensiveisLote]
  );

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
  }, [appliedQ, beneficioFiltro, loadSensiveisLote]);

  useEffect(() => {
    if (!selected) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setSelected(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected]);

  const loadMensagensCliente = useCallback(async (clienteId: string) => {
    setLoadingMsgs(true);
    try {
      const res = await fetchJsonSafe<{
        mensagens?: ChatItemDTO[];
        error?: string;
      }>(`/api/clientes/${clienteId}/chat`, { cache: "no-store" });
      if (res.ok && res.data?.mensagens) {
        setMensagens(res.data.mensagens);
      } else {
        setMensagens([]);
      }
    } finally {
      setLoadingMsgs(false);
    }
  }, []);

  const loadDocumentosCliente = useCallback(async (clienteId: string) => {
    setLoadingDocs(true);
    try {
      const res = await fetchJsonSafe<{
        documentos?: DocumentoOperacionalDTO[];
        error?: string;
      }>(`/api/clientes/${clienteId}/documentos`, { cache: "no-store" });
      if (res.ok && res.data?.documentos) {
        setDocumentos(res.data.documentos);
      } else {
        setDocumentos([]);
      }
    } finally {
      setLoadingDocs(false);
    }
  }, []);

  async function uploadClienteFile(
    clienteId: string,
    file: File,
    atualizacaoId: string | null = null
  ): Promise<{ ok: boolean; error?: string }> {
    const allowed = ["application/pdf", "image/jpeg", "image/png"];
    if (!allowed.includes(file.type)) {
      return { ok: false, error: "Envie apenas arquivos PDF, JPG ou PNG." };
    }
    if (file.size <= 0 || file.size > 52_428_800) {
      return { ok: false, error: "Tamanho maximo permitido: 50 MB." };
    }

    const sha256Hash = await computeFileSha256Hex(file);
    const initRes = await fetchJsonSafe<{
      documento?: { id: string };
      upload?: { uploadUrl: string; headers?: Record<string, string> };
      error?: string;
    }>("/api/documentos/upload-init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cliente_id: clienteId,
        caso_id: null,
        atualizacao_id: atualizacaoId,
        nome_original: file.name,
        categoria_documento: "outro",
        mime_type: file.type,
        tamanho_bytes: file.size,
        sha256_hash: sha256Hash,
      }),
    });

    const docId = initRes.data?.documento?.id;
    const uploadUrl = initRes.data?.upload?.uploadUrl;
    if (!initRes.ok || !docId || !uploadUrl) {
      return {
        ok: false,
        error: initRes.data?.error ?? "Falha ao iniciar upload do arquivo.",
      };
    }

    const putRes = await fetch(uploadUrl, {
      method: "PUT",
      headers: initRes.data?.upload?.headers ?? { "Content-Type": file.type },
      body: file,
    });

    if (!putRes.ok) {
      return { ok: false, error: "Falha ao transferir arquivo para o cofre." };
    }

    const confirmRes = await fetchJsonSafe<{ error?: string }>(
      `/api/documentos/${docId}/confirm`,
      { method: "POST" }
    );

    if (!confirmRes.ok) {
      return {
        ok: false,
        error: confirmRes.data?.error ?? "Falha ao validar integridade do arquivo.",
      };
    }

    return { ok: true };
  }

  async function handleOpenDocumento(docId: string) {
    setOpeningDocId(docId);
    setDrawerFeedback(null);
    try {
      const res = await fetchJsonSafe<{ signedUrl?: string; error?: string }>(
        `/api/documentos/${docId}/acesso`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ finalidade: "visualizacao" }),
        }
      );
      if (!res.ok || !res.data?.signedUrl) {
        setDrawerFeedback({
          tone: "error",
          text: res.data?.error ?? "Nao foi possivel abrir o arquivo.",
        });
        return;
      }
      window.open(res.data.signedUrl, "_blank", "noopener,noreferrer");
    } finally {
      setOpeningDocId(null);
    }
  }

  function handleStandaloneUpload(file: File) {
    if (!selected) return;
    setUploadingStandalone(true);
    setDrawerFeedback(null);
    void uploadClienteFile(selected.id, file, null).then(async (up) => {
      setUploadingStandalone(false);
      if (folderFileInputRef.current) {
        folderFileInputRef.current.value = "";
      }
      if (!up.ok) {
        setDrawerFeedback({
          tone: "error",
          text: up.error ?? "Falha ao enviar arquivo.",
        });
      } else {
        setDrawerFeedback({
          tone: "success",
          text: `Arquivo "${file.name}" adicionado a pasta do cliente.`,
        });
        await loadDocumentosCliente(selected.id);
      }
    });
  }

  function handleMsgDrop(e: DragEvent<HTMLFormElement>) {
    e.preventDefault();
    setDraggingMsgFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setAnexoArquivo(file);
    }
  }

  function handleFolderDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDraggingFolderFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleStandaloneUpload(file);
    }
  }

  async function handleRevealSensivel() {
    if (!selected) return;
    setSensivelLoading(true);
    setSensivelMfaRequired(false);
    setDrawerFeedback(null);
    try {
      const res = await fetchJsonSafe<{
        cpf?: string;
        possui_senha_gov?: boolean;
        pode_ver_senha_gov?: boolean;
        senha_gov?: string | null;
        vault_unavailable?: boolean;
        code?: string;
        error?: string;
      }>(`/api/clientes/${selected.id}/sensivel`, { cache: "no-store" });

      if (!res.ok) {
        if (res.data?.code === "MFA_REQUIRED") {
          setSensivelMfaRequired(true);
        } else {
          setDrawerFeedback({
            tone: "error",
            text: res.data?.error ?? "Nao foi possivel revelar os dados sensiveis.",
          });
        }
        return;
      }

      if (res.data?.cpf) {
        setSensivelData({
          cpf: res.data.cpf,
          possui_senha_gov: Boolean(res.data.possui_senha_gov),
          pode_ver_senha_gov: Boolean(res.data.pode_ver_senha_gov),
          senha_gov: res.data.senha_gov ?? null,
          vault_unavailable: Boolean(res.data.vault_unavailable),
        });
      }
    } finally {
      setSensivelLoading(false);
    }
  }

  async function handleSaveSenhaGov(e: FormEvent) {
    e.preventDefault();
    if (!selected || !novaSenhaGov.trim()) return;
    setSavingSenhaGov(true);
    setDrawerFeedback(null);
    try {
      const res = await fetchJsonSafe<{ error?: string; code?: string }>(
        `/api/clientes/${selected.id}/sensivel`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ senha_gov: novaSenhaGov.trim() }),
        }
      );

      if (!res.ok) {
        if (res.data?.code === "MFA_REQUIRED") {
          setSensivelMfaRequired(true);
        }
        setDrawerFeedback({
          tone: "error",
          text: res.data?.error ?? "Nao foi possivel salvar a senha Gov.br.",
        });
        return;
      }

      setNovaSenhaGov("");
      setDrawerFeedback({
        tone: "success",
        text: "Senha Gov.br criptografada e salva no cofre com auditoria.",
      });
      await handleRevealSensivel();
      await loadSensiveisLote(clientes.map((c) => c.id));
    } finally {
      setSavingSenhaGov(false);
    }
  }

  function openClientDrawer(item: CarteiraClienteDTO) {
    setSelected(item);
    setDrawerTab("mensagens");
    setDrawerFeedback(null);
    setNovaMensagem("");
    setNovaTag("atendimento");
    setAnexoArquivo(null);
    setSensivelData(null);
    setSensivelMfaRequired(false);
    setNovaSenhaGov("");

    // Popular ficha editavel
    setEditNome(item.nome_completo);
    setEditNasc(item.data_nascimento ?? "");
    setEditTel(item.telefone ?? "");
    setEditTelTipo(item.telefone_tipo ?? "titular");
    setEditTelefonesAdicionais(item.telefones_adicionais ?? []);
    setEditEmail(item.email ?? "");
    setEditBeneficio(item.beneficio_interesse ?? "");
    setEditCadNaoTem(item.cadunico_status === "nao_possui");
    setEditCadNaoSabeData(item.cadunico_status === "possui_sem_data");
    setEditCadData(item.cadunico_ultima_atualizacao ?? "");
    if (item.indicador_id) {
      setEditIndModo("fixo");
      setEditIndId(item.indicador_id);
      setEditIndAvulso("");
    } else if (item.indicador_avulso) {
      setEditIndModo("avulso");
      setEditIndId("");
      setEditIndAvulso(item.indicador_avulso);
    } else {
      setEditIndModo("nenhum");
      setEditIndId("");
      setEditIndAvulso("");
    }
    setEditCidPrincipal(item.cid_principal ?? "");
    setEditCidsSecRaw((item.cids_secundarios ?? []).join(", "));
    setEditObs(item.observacoes_gerais ?? "");

    void loadMensagensCliente(item.id);
    void loadDocumentosCliente(item.id);
  }

  async function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    setAppliedQ(q);
    await loadCarteira(q, beneficioFiltro);
  }

  async function handleSendMensagem(e: FormEvent) {
    e.preventDefault();
    if (!selected || !novaMensagem.trim()) return;
    setEnviandoMsg(true);
    setDrawerFeedback(null);
    try {
      const res = await fetchJsonSafe<{
        mensagem?: ChatItemDTO;
        error?: string;
      }>(`/api/clientes/${selected.id}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mensagem: novaMensagem.trim(),
          tipo_evento: "atendimento_cliente",
          tag_atendimento: novaTag,
          fixada: false,
        }),
      });
      if (!res.ok || !res.data?.mensagem) {
        setDrawerFeedback({
          tone: "error",
          text: res.data?.error ?? "Falha ao registrar mensagem.",
        });
        return;
      }

      if (anexoArquivo) {
        const up = await uploadClienteFile(
          selected.id,
          anexoArquivo,
          res.data.mensagem.id
        );
        if (!up.ok) {
          setDrawerFeedback({
            tone: "error",
            text: `Mensagem salva, mas o anexo falhou: ${up.error ?? "erro no upload"}`,
          });
        } else {
          setDrawerFeedback({
            tone: "success",
            text: "Mensagem e arquivo anexado registrados com sucesso.",
          });
        }
        setAnexoArquivo(null);
        if (msgFileInputRef.current) msgFileInputRef.current.value = "";
        await loadDocumentosCliente(selected.id);
      } else {
        setDrawerFeedback({
          tone: "success",
          text: "Mensagem registrada no historico do cliente.",
        });
      }

      setNovaMensagem("");
      await loadMensagensCliente(selected.id);
      await loadCarteira(appliedQ, beneficioFiltro);
    } finally {
      setEnviandoMsg(false);
    }
  }

  async function handleSaveFicha(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSavingFicha(true);
    setDrawerFeedback(null);
    try {
      const editCadStatus: CadUnicoStatus = editCadNaoTem
        ? "nao_possui"
        : editCadNaoSabeData
          ? "possui_sem_data"
          : editCadData
            ? "possui"
            : "nao_informado";

      const res = await fetchJsonSafe<{
        cliente?: Partial<CarteiraClienteDTO>;
        error?: string;
      }>(`/api/clientes/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome_completo: normalizeUpperName(editNome),
          data_nascimento: editNasc || null,
          telefone: editTel.trim() || null,
          telefone_tipo: editTelTipo,
          telefones_adicionais: editTelefonesAdicionais.filter(
            (t) => t.numero.replace(/\D/g, "").length >= 8
          ),
          email: editEmail.trim() || null,
          beneficio_interesse:
            (editBeneficio || null) as BeneficioPrevidenciario | null,
          cadunico_status: editCadStatus,
          cadunico_ultima_atualizacao:
            editCadStatus === "possui" ? editCadData || null : null,
          indicador_id: editIndModo === "fixo" ? editIndId || null : null,
          indicador_avulso:
            editIndModo === "avulso" ? editIndAvulso.trim() || null : null,
          cid_principal: editCidPrincipal.trim() || null,
          cids_secundarios: parseCidsList(editCidsSecRaw),
          observacoes_gerais: editObs.trim() || null,
        }),
      });

      if (!res.ok) {
        setDrawerFeedback({
          tone: "error",
          text: res.data?.error ?? "Falha ao atualizar ficha do cliente.",
        });
        return;
      }

      if (res.data?.cliente) {
        setSelected((prev) =>
          prev ? { ...prev, ...res.data?.cliente } : prev
        );
      }

      setDrawerFeedback({
        tone: "success",
        text: "Ficha do cliente atualizada e auditada com sucesso.",
      });
      await loadCarteira(appliedQ, beneficioFiltro);
    } finally {
      setSavingFicha(false);
    }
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
            onClick={() => setBeneficioFiltro("")}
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
              onClick={() => setBeneficioFiltro(b.value)}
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
                              <span className="font-sans text-[11px] text-[var(--text-muted)]">
                                Nao cadastrada
                              </span>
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
                          onClick={() => openClientDrawer(cl)}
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

      {/* Slide-over Drawer: Mensagens com Tags + Ficha Completa Editavel */}
      {selected ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Dossie de ${selected.nome_completo}`}
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/55"
        >
          <button
            type="button"
            aria-label="Fechar dossie"
            onClick={() => setSelected(null)}
            className="flex-1"
          />
          <div className="flex h-full w-full max-w-2xl flex-col border-l border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
              <div className="min-w-0">
                <h3 className="truncate text-base font-semibold text-[var(--text-primary)]">
                  {selected.nome_completo}
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  {selected.cpf_mascarado}
                  {selected.cid_principal
                    ? ` · CID Principal: ${selected.cid_principal}`
                    : ""}
                </p>
                {selected.contrato_assinado || selected.procuracao_assinada ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {selected.contrato_assinado ? (
                      <Badge tone="success">
                        Contrato assinado
                        {selected.contrato_assinado_em
                          ? ` (${new Date(selected.contrato_assinado_em).toLocaleDateString("pt-BR")})`
                          : ""}
                      </Badge>
                    ) : null}
                    {selected.procuracao_assinada ? (
                      <Badge tone="success">
                        Procuracao assinada
                        {selected.procuracao_assinada_em
                          ? ` (${new Date(selected.procuracao_assinada_em).toLocaleDateString("pt-BR")})`
                          : ""}
                      </Badge>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Fechar"
                className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
              >
                <IconX className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2 border-b border-[var(--border-subtle)] px-5 py-2.5">
              <button
                type="button"
                onClick={() => {
                  setDrawerTab("mensagens");
                  setDrawerFeedback(null);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  drawerTab === "mensagens"
                    ? "bg-[var(--brand-soft)] text-[var(--brand-text)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Atualizacoes ({mensagens.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawerTab("arquivos");
                  setDrawerFeedback(null);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  drawerTab === "arquivos"
                    ? "bg-[var(--brand-soft)] text-[var(--brand-text)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Arquivos ({documentos.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawerTab("ficha");
                  setDrawerFeedback(null);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  drawerTab === "ficha"
                    ? "bg-[var(--brand-soft)] text-[var(--brand-text)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Ficha & Cofre Gov.br
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {drawerFeedback ? (
                <Alert tone={drawerFeedback.tone} className="mb-4 text-xs">
                  {drawerFeedback.text}
                </Alert>
              ) : null}

              {drawerTab === "mensagens" ? (
                <div className="space-y-5">
                  {/* Nova mensagem com Tag + Drag & Drop */}
                  <form
                    onSubmit={handleSendMensagem}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDraggingMsgFile(true);
                    }}
                    onDragLeave={() => setDraggingMsgFile(false)}
                    onDrop={handleMsgDrop}
                    className={`space-y-3 rounded-xl border p-4 transition ${
                      draggingMsgFile
                        ? "border-dashed border-[var(--brand-primary)] bg-[var(--brand-soft)]/50"
                        : "border-[var(--border-subtle)] bg-[var(--surface-muted)]/40"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        Registrar ocorrencia / atendimento
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {TAGS_ATENDIMENTO.map((t) => (
                          <button
                            key={t.value}
                            type="button"
                            onClick={() => setNovaTag(t.value)}
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                              novaTag === t.value
                                ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                                : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)]"
                            }`}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <RichMessageEditor
                      rows={3}
                      required
                      value={novaMensagem}
                      onChange={setNovaMensagem}
                      placeholder="Ex: Cliente compareceu para pagamento da parcela / acerto financeiro / entrega de laudo..."
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <input
                          ref={msgFileInputRef}
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                          onChange={(e) =>
                            setAnexoArquivo(e.target.files?.[0] ?? null)
                          }
                          className="hidden"
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => msgFileInputRef.current?.click()}
                        >
                          📎 Anexar arquivo
                        </Button>
                        {anexoArquivo ? (
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--brand-soft)] px-2 py-1 text-[11px] font-medium text-[var(--brand-text)]">
                            {anexoArquivo.name}
                            <button
                              type="button"
                              onClick={() => {
                                setAnexoArquivo(null);
                                if (msgFileInputRef.current) {
                                  msgFileInputRef.current.value = "";
                                }
                              }}
                              className="hover:underline"
                            >
                              ×
                            </button>
                          </span>
                        ) : null}
                      </div>
                      <Button type="submit" size="sm" disabled={enviandoMsg}>
                        {enviandoMsg
                          ? "Registrando..."
                          : "Salvar atualizacao"}
                      </Button>
                    </div>
                  </form>

                  {/* Baloes de mensagem + anexos vinculados */}
                  {loadingMsgs ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      Carregando historico...
                    </p>
                  ) : mensagens.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-muted)]">
                      Nenhuma mensagem registrada ainda para este cliente.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {mensagens.map((msg) => {
                        const attached = documentos.filter(
                          (d) => d.atualizacao_id === msg.id
                        );
                        return (
                          <div
                            key={msg.id}
                            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)]/30 p-3.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <Badge tone={getTagTone(msg.tag_atendimento)}>
                                  {getTagAtendimentoLabel(msg.tag_atendimento)}
                                </Badge>
                                <span className="text-xs font-semibold text-[var(--text-primary)]">
                                  {msg.autor_nome}
                                </span>
                              </div>
                              <span className="text-[11px] text-[var(--text-muted)]">
                                {new Date(msg.criado_em).toLocaleString(
                                  "pt-BR"
                                )}
                              </span>
                            </div>
                            <div className="mt-2">
                              <RichMessageContent content={msg.mensagem} />
                            </div>
                            {attached.length > 0 ? (
                              <div className="mt-2.5 flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-2">
                                {attached.map((doc) => (
                                  <button
                                    key={doc.id}
                                    type="button"
                                    disabled={openingDocId === doc.id}
                                    onClick={() =>
                                      void handleOpenDocumento(doc.id)
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1 text-xs font-medium text-[var(--brand-text)] hover:border-[var(--brand-primary)]"
                                  >
                                    <span>📄 {doc.nome_original}</span>
                                    <span className="text-[10px] text-[var(--text-muted)]">
                                      ({formatFileSize(doc.tamanho_bytes)})
                                    </span>
                                  </button>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : drawerTab === "arquivos" ? (
                <div className="space-y-4">
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDraggingFolderFile(true);
                    }}
                    onDragLeave={() => setDraggingFolderFile(false)}
                    onDrop={handleFolderDrop}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-dashed p-5 transition ${
                      draggingFolderFile
                        ? "border-[var(--brand-primary)] bg-[var(--brand-soft)]/50"
                        : "border-[var(--border-subtle)] bg-[var(--surface-muted)]/40"
                    }`}
                  >
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        Pasta Privada do Cliente — Arraste e solte aqui
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Arraste um PDF, JPG ou PNG (ate 50 MB) para esta area ou
                        clique no botao ao lado.
                      </p>
                    </div>
                    <div>
                      <input
                        ref={folderFileInputRef}
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleStandaloneUpload(f);
                        }}
                        className="hidden"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={uploadingStandalone}
                        onClick={() => folderFileInputRef.current?.click()}
                      >
                        {uploadingStandalone
                          ? "Enviando..."
                          : "+ Adicionar arquivo"}
                      </Button>
                    </div>
                  </div>

                  {loadingDocs ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      Carregando arquivos...
                    </p>
                  ) : documentos.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-muted)]">
                      Nenhum arquivo anexado na pasta deste cliente.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
                      {documentos.map((doc) => (
                        <li
                          key={doc.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-[var(--text-primary)]">
                              📄 {doc.nome_original}
                            </p>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              {formatFileSize(doc.tamanho_bytes)} · Enviado por{" "}
                              {doc.enviado_por_nome} em{" "}
                              {new Date(doc.criado_em).toLocaleDateString(
                                "pt-BR"
                              )}
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={openingDocId === doc.id}
                            onClick={() => void handleOpenDocumento(doc.id)}
                          >
                            {openingDocId === doc.id ? "Abrindo..." : "Abrir"}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Cofre Seguro: CPF Completo + Senha Gov.br (MFA obrigatorio) */}
                  <div className="space-y-3 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-muted)]/40 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <IconLock className="h-4 w-4 text-[var(--brand-text)]" />
                        <div>
                          <p className="text-xs font-semibold text-[var(--text-primary)]">
                            Dados Sensiveis (CPF Completo e Senha Gov.br)
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            Exige MFA verificado (aal2). Todo acesso e gravado
                            em auditoria.
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={sensivelLoading}
                        onClick={() => void handleRevealSensivel()}
                      >
                        {sensivelLoading
                          ? "Verificando MFA..."
                          : sensivelData
                            ? "Atualizar cofre"
                            : "Revelar com MFA"}
                      </Button>
                    </div>

                    {sensivelMfaRequired ? (
                      <Alert tone="warning" className="text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            Verificacao MFA (aal2) obrigatoria para visualizar
                            CPF completo e Senha Gov.br.
                          </span>
                          <Link
                            href="/mfa"
                            className="font-semibold underline"
                          >
                            Verificar MFA agora
                          </Link>
                        </div>
                      </Alert>
                    ) : null}

                    {sensivelData ? (
                      <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 text-xs">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <span className="text-[11px] text-[var(--text-muted)]">
                              CPF Completo
                            </span>
                            <p className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                              {sensivelData.cpf}
                            </p>
                          </div>
                          <div>
                            <span className="text-[11px] text-[var(--text-muted)]">
                              Senha Gov.br
                            </span>
                            <p className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                              {!sensivelData.pode_ver_senha_gov
                                ? "Restrito (admin/advogado/analista)"
                                : sensivelData.vault_unavailable
                                  ? "Cofre nao configurado (CLIENT_VAULT_KEY)"
                                  : sensivelData.senha_gov ??
                                    "Nao cadastrada"}
                            </p>
                          </div>
                        </div>

                        {sensivelData.pode_ver_senha_gov ? (
                          <form
                            onSubmit={handleSaveSenhaGov}
                            className="flex flex-wrap items-end gap-2 border-t border-[var(--border-subtle)] pt-3"
                          >
                            <div className="min-w-[180px] flex-1">
                              <FieldLabel htmlFor="nova-senha-gov">
                                Cadastrar / atualizar senha Gov.br
                              </FieldLabel>
                              <Input
                                id="nova-senha-gov"
                                type="password"
                                autoComplete="new-password"
                                value={novaSenhaGov}
                                onChange={(e) =>
                                  setNovaSenhaGov(e.target.value)
                                }
                                placeholder="Digite a nova senha Gov.br..."
                                className="mt-1"
                              />
                            </div>
                            <Button
                              type="submit"
                              size="sm"
                              disabled={savingSenhaGov || !novaSenhaGov.trim()}
                            >
                              {savingSenhaGov ? "Salvando..." : "Salvar Gov.br"}
                            </Button>
                          </form>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  <form onSubmit={handleSaveFicha} className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <FieldLabel htmlFor="edit-nome">
                        Nome completo (CAIXA ALTA)
                      </FieldLabel>
                      <Input
                        id="edit-nome"
                        required
                        value={editNome}
                        onChange={(e) =>
                          setEditNome(e.target.value.toLocaleUpperCase("pt-BR"))
                        }
                        className="mt-1 uppercase"
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="edit-nasc">
                        Data de nascimento
                      </FieldLabel>
                      <Input
                        id="edit-nasc"
                        type="date"
                        value={editNasc}
                        onChange={(e) => setEditNasc(e.target.value)}
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="edit-benef">
                        Beneficio principal
                      </FieldLabel>
                      <Select
                        id="edit-benef"
                        value={editBeneficio}
                        onChange={(e) => setEditBeneficio(e.target.value)}
                        className="mt-1"
                      >
                        <option value="">Nao definido</option>
                        {BENEFICIOS_PREVIDENCIARIOS.map((b) => (
                          <option key={b.value} value={b.value}>
                            {b.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <FieldLabel htmlFor="edit-tel">
                        Telefone principal
                      </FieldLabel>
                      <Input
                        id="edit-tel"
                        inputMode="tel"
                        maxLength={15}
                        value={editTel}
                        onChange={(e) =>
                          setEditTel(formatPhoneInput(e.target.value))
                        }
                        className="mt-1 font-mono"
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="edit-tel-tipo">
                        Titularidade do telefone
                      </FieldLabel>
                      <Select
                        id="edit-tel-tipo"
                        value={editTelTipo}
                        onChange={(e) =>
                          setEditTelTipo(e.target.value as TelefoneTipo)
                        }
                        className="mt-1"
                      >
                        <option value="titular">Titular</option>
                        <option value="acompanhante">Acompanhante</option>
                      </Select>
                    </div>
                    <div className="sm:col-span-2">
                      <div className="flex items-center justify-between">
                        <FieldLabel>Telefones adicionais</FieldLabel>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={editTelefonesAdicionais.length >= 10}
                          onClick={() =>
                            setEditTelefonesAdicionais((prev) => [
                              ...prev,
                              {
                                numero: "",
                                tipo: "acompanhante",
                                nome: "",
                                vinculo: "",
                              },
                            ])
                          }
                        >
                          + Adicionar telefone
                        </Button>
                      </div>
                      <div className="mt-2 space-y-2">
                        {editTelefonesAdicionais.map((extra, idx) => (
                          <div
                            key={idx}
                            className="grid gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)]/40 p-2 sm:grid-cols-12"
                          >
                            <div className="sm:col-span-4">
                              <Input
                                inputMode="tel"
                                maxLength={15}
                                value={extra.numero}
                                onChange={(e) => {
                                  const f = formatPhoneInput(e.target.value);
                                  setEditTelefonesAdicionais((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, numero: f } : item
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
                                  const t = e.target.value as TelefoneTipo;
                                  setEditTelefonesAdicionais((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, tipo: t } : item
                                    )
                                  );
                                }}
                                className="text-xs"
                              >
                                <option value="titular">Titular</option>
                                <option value="acompanhante">
                                  Acompanhante
                                </option>
                              </Select>
                            </div>
                            <div className="sm:col-span-3">
                              <Input
                                value={extra.nome ?? ""}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setEditTelefonesAdicionais((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, nome: v } : item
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
                                  setEditTelefonesAdicionais((prev) =>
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
                    </div>
                    <div className="sm:col-span-2">
                      <FieldLabel htmlFor="edit-email">E-mail</FieldLabel>
                      <Input
                        id="edit-email"
                        type="email"
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        className="mt-1"
                      />
                    </div>
                  </div>

                  {/* CadUnico: Data direta + 2 checkboxes */}
                  <div className="space-y-2.5 rounded-lg border border-[var(--border-subtle)] p-3">
                    <div>
                      <FieldLabel htmlFor="edit-cad-data">
                        Ultima atualizacao do Cadastro Unico (CadUnico)
                      </FieldLabel>
                      <Input
                        id="edit-cad-data"
                        type="date"
                        disabled={editCadNaoTem || editCadNaoSabeData}
                        value={editCadData}
                        onChange={(e) => setEditCadData(e.target.value)}
                        className="mt-1 disabled:opacity-50"
                      />
                    </div>
                    <div className="flex flex-wrap gap-4 text-xs text-[var(--text-secondary)]">
                      <label className="inline-flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={editCadNaoTem}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setEditCadNaoTem(checked);
                            if (checked) {
                              setEditCadNaoSabeData(false);
                              setEditCadData("");
                            }
                          }}
                          className="h-4 w-4 rounded border-[var(--border-strong)]"
                        />
                        <span>Nao tem Cadastro Unico</span>
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={editCadNaoSabeData}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setEditCadNaoSabeData(checked);
                            if (checked) {
                              setEditCadNaoTem(false);
                              setEditCadData("");
                            }
                          }}
                          className="h-4 w-4 rounded border-[var(--border-strong)]"
                        />
                        <span>Nao sabe a data da ultima atualizacao</span>
                      </label>
                    </div>
                  </div>

                  {/* Indicador */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <FieldLabel htmlFor="edit-ind-modo">
                        Tipo de indicador
                      </FieldLabel>
                      <Select
                        id="edit-ind-modo"
                        value={editIndModo}
                        onChange={(e) =>
                          setEditIndModo(
                            e.target.value as "nenhum" | "fixo" | "avulso"
                          )
                        }
                        className="mt-1"
                      >
                        <option value="nenhum">Sem indicador</option>
                        <option value="fixo">Indicador fixo</option>
                        <option value="avulso">Indicador avulso</option>
                      </Select>
                    </div>
                    {editIndModo === "fixo" ? (
                      <div>
                        <FieldLabel htmlFor="edit-ind-id">
                          Indicador cadastrado
                        </FieldLabel>
                        <Select
                          id="edit-ind-id"
                          value={editIndId}
                          onChange={(e) => setEditIndId(e.target.value)}
                          className="mt-1"
                        >
                          <option value="">Selecionar...</option>
                          {indicadores.map((ind) => (
                            <option key={ind.id} value={ind.id}>
                              {ind.nome}
                            </option>
                          ))}
                        </Select>
                      </div>
                    ) : editIndModo === "avulso" ? (
                      <div>
                        <FieldLabel htmlFor="edit-ind-av">
                          Nome do indicador avulso
                        </FieldLabel>
                        <Input
                          id="edit-ind-av"
                          value={editIndAvulso}
                          onChange={(e) => setEditIndAvulso(e.target.value)}
                          className="mt-1"
                        />
                      </div>
                    ) : null}
                  </div>

                  {/* CID-10 */}
                  <div className="grid gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)]/40 p-3 sm:grid-cols-2">
                    <div>
                      <FieldLabel htmlFor="edit-cid-p">
                        CID-10 Principal
                      </FieldLabel>
                      <Input
                        id="edit-cid-p"
                        value={editCidPrincipal}
                        onChange={(e) =>
                          setEditCidPrincipal(e.target.value.toUpperCase())
                        }
                        placeholder="Ex: M54.5"
                        className="mt-1 font-mono uppercase"
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="edit-cid-s">
                        CIDs Secundarios (virgula)
                      </FieldLabel>
                      <Input
                        id="edit-cid-s"
                        value={editCidsSecRaw}
                        onChange={(e) =>
                          setEditCidsSecRaw(e.target.value.toUpperCase())
                        }
                        placeholder="Ex: I10, F32.1"
                        className="mt-1 font-mono uppercase"
                      />
                    </div>
                  </div>

                  <div>
                    <FieldLabel htmlFor="edit-obs">
                      Observacoes gerais
                    </FieldLabel>
                    <textarea
                      id="edit-obs"
                      rows={3}
                      value={editObs}
                      onChange={(e) => setEditObs(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-ring)]"
                    />
                  </div>

                  <div className="flex justify-end">
                    <Button type="submit" disabled={savingFicha}>
                      {savingFicha ? "Salvando..." : "Salvar alteracoes"}
                    </Button>
                  </div>
                </form>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
