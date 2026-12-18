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
  BENEFICIOS_CONCRETOS,
  BENEFICIOS_PREVIDENCIARIOS,
  buildWhatsAppUrl,
  formatCpfInput,
  formatDurationMs,
  formatPhoneInput,
  getBeneficioShortLabel,
  getMesaLabel,
  getRepresentanteTipoLabel,
  getTagAtendimentoLabel,
  GOVBR_SITUACOES,
  normalizeUpperName,
  parseCidsList,
  REPRESENTANTE_TIPOS,
  TAGS_ATENDIMENTO,
  type BeneficioConcreto,
  type BeneficioPrevidenciario,
  type CadUnicoStatus,
  type GovBrSituacao,
  type MesaAtendimento,
  type RepresentanteTipo,
  type TagAtendimento,
  type TelefoneAdicional,
  type TelefoneTipo,
} from "@/shared/previdenciario";
import {
  Alert,
  Badge,
  Button,
  FieldLabel,
  Input,
  Select,
} from "@/shared/ui/primitives";
import {
  IconFileText,
  IconKey,
  IconLock,
  IconUserCheck,
  IconWhatsApp,
  IconX,
} from "@/shared/ui/icons";
import { FloatingToast } from "@/shared/ui/Toast";
import {
  RichMessageContent,
  RichMessageEditor,
} from "@/modules/clientes/components/RichMessageBox";
import { DocumentSplitViewer } from "@/modules/documentos/components/DocumentSplitViewer";
import type { CarteiraClienteDTO } from "@/modules/clientes/repository";
import type { IndicadorDTO } from "@/modules/indicadores/repository";
import type { ChatItemDTO } from "@/modules/chat/repository";
import type { DocumentoOperacionalDTO } from "@/modules/documentos/repository";
import type { ClienteAtendimentoHistoricoDTO } from "@/app/api/clientes/[id]/atendimentos/route";
import type {
  AnaliseDocumentoResult,
  ResumoHistoricoResult,
} from "@/modules/ia/service";
import {
  auditarPastaPorBeneficio,
  BENEFICIO_CHECKLIST_KEYS,
  BENEFICIO_CHECKLISTS,
  mapClienteBeneficioToChecklist,
  type BeneficioChecklistKey,
} from "@/modules/ia/beneficios-checklist";
import { analiseDocumentoOutputSchema } from "@/modules/ia/schemas";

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

export type DrawerTab = "mensagens" | "arquivos" | "visitas" | "ficha";

interface ClientDossierDrawerProps {
  clienteId: string | null;
  initialTab?: DrawerTab;
  indicadores: IndicadorDTO[];
  onClose: () => void;
  onUpdated?: () => void;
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

export function ClientDossierDrawer({
  clienteId,
  initialTab = "mensagens",
  indicadores,
  onClose,
  onUpdated,
}: ClientDossierDrawerProps) {
  const [cliente, setCliente] = useState<CarteiraClienteDTO | null>(null);
  const [loadingCliente, setLoadingCliente] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>(initialTab);

  // Mensagens & Anexos
  const [mensagens, setMensagens] = useState<ChatItemDTO[]>([]);
  const [documentos, setDocumentos] = useState<DocumentoOperacionalDTO[]>([]);
  const [visitas, setVisitas] = useState<ClienteAtendimentoHistoricoDTO[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [novaMensagem, setNovaMensagem] = useState("");
  const [novaTag, setNovaTag] = useState<TagAtendimento>("atendimento");
  const [anexoArquivo, setAnexoArquivo] = useState<File | null>(null);
  const [enviandoMsg, setEnviandoMsg] = useState(false);
  const [uploadingStandalone, setUploadingStandalone] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<DocumentoOperacionalDTO | null>(
    null
  );
  const [draggingMsgFile, setDraggingMsgFile] = useState(false);
  const [draggingFolderFile, setDraggingFolderFile] = useState(false);
  const msgFileInputRef = useRef<HTMLInputElement | null>(null);
  const folderFileInputRef = useRef<HTMLInputElement | null>(null);

  // Cofre sensivel (CPF completo + Senha Gov.br com MFA aal2)
  const [sensivelLoading, setSensivelLoading] = useState(false);
  const [sensivelMfaRequired, setSensivelMfaRequired] = useState(false);
  const [sensivelData, setSensivelData] = useState<{
    cpf: string;
    representante_cpf: string | null;
    possui_senha_gov: boolean;
    pode_ver_senha_gov: boolean;
    senha_gov: string | null;
    vault_unavailable: boolean;
  } | null>(null);
  const [novaSenhaGov, setNovaSenhaGov] = useState("");
  const [savingSenhaGov, setSavingSenhaGov] = useState(false);
  const [copiedField, setCopiedField] = useState<
    "nome" | "cpf" | "rep_cpf" | "gov" | null
  >(null);

  const [drawerFeedback, setDrawerFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  // Assistente de IA (Resumo de Historico + Analise de Laudos/Arquivos)
  const [resumoIaLoading, setResumoIaLoading] = useState(false);
  const [resumoIa, setResumoIa] = useState<ResumoHistoricoResult | null>(null);
  const [resumoIaErro, setResumoIaErro] = useState<string | null>(null);
  const [copiedWaMsg, setCopiedWaMsg] = useState(false);
  const [analisandoDocId, setAnalisandoDocId] = useState<string | null>(null);
  const [analiseDoc, setAnaliseDoc] = useState<AnaliseDocumentoResult | null>(
    null
  );
  const [analiseDocErro, setAnaliseDocErro] = useState<string | null>(null);
  const [aplicandoCids, setAplicandoCids] = useState(false);
  const [salvandoAnaliseChat, setSalvandoAnaliseChat] = useState(false);
  const [beneficioAuditoria, setBeneficioAuditoria] =
    useState<BeneficioChecklistKey>("bpc_87");
  const [auditandoPasta, setAuditandoPasta] = useState(false);
  const [auditProgresso, setAuditProgresso] = useState<{
    atual: number;
    total: number;
  } | null>(null);
  const [gerandoZip, setGerandoZip] = useState(false);
  const [copiedWaPendencias, setCopiedWaPendencias] = useState(false);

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
  const [editBeneficiosAvaliados, setEditBeneficiosAvaliados] = useState<
    BeneficioConcreto[]
  >([]);
  const [editContratoAssinado, setEditContratoAssinado] = useState(false);
  const [editProcuracaoAssinada, setEditProcuracaoAssinada] = useState(false);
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
  const [editPossuiRep, setEditPossuiRep] = useState(false);
  const [editRepTipo, setEditRepTipo] =
    useState<RepresentanteTipo>("representante_legal");
  const [editRepNome, setEditRepNome] = useState("");
  const [editRepVinculo, setEditRepVinculo] = useState("");
  const [editRepCpf, setEditRepCpf] = useState("");
  const [editGovSituacao, setEditGovSituacao] =
    useState<GovBrSituacao>("nao_informado");
  const [editGovObs, setEditGovObs] = useState("");
  const [savingFicha, setSavingFicha] = useState(false);

  const populateEditForm = useCallback((item: CarteiraClienteDTO) => {
    setEditNome(item.nome_completo);
    setEditNasc(item.data_nascimento ?? "");
    setEditTel(item.telefone ?? "");
    setEditTelTipo(item.telefone_tipo ?? "titular");
    setEditTelefonesAdicionais(item.telefones_adicionais ?? []);
    setEditEmail(item.email ?? "");
    setEditBeneficio(item.beneficio_interesse ?? "");
    setEditBeneficiosAvaliados(item.beneficios_avaliados ?? []);
    setEditContratoAssinado(Boolean(item.contrato_assinado));
    setEditProcuracaoAssinada(Boolean(item.procuracao_assinada));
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
    setEditPossuiRep(Boolean(item.possui_representante));
    setEditRepTipo(item.representante_tipo ?? "representante_legal");
    setEditRepNome(item.representante_nome ?? "");
    setEditRepVinculo(item.representante_vinculo ?? "");
    setEditRepCpf("");
    setEditGovSituacao(item.govbr_situacao ?? "nao_informado");
    setEditGovObs(item.govbr_observacao ?? "");
  }, []);

  const loadMensagens = useCallback(async (id: string) => {
    setLoadingMsgs(true);
    try {
      const res = await fetchJsonSafe<{ mensagens?: ChatItemDTO[] }>(
        `/api/clientes/${id}/chat`,
        { cache: "no-store" }
      );
      setMensagens(res.ok && res.data?.mensagens ? res.data.mensagens : []);
    } finally {
      setLoadingMsgs(false);
    }
  }, []);

  const loadDocumentos = useCallback(async (id: string) => {
    setLoadingDocs(true);
    try {
      const res = await fetchJsonSafe<{
        documentos?: DocumentoOperacionalDTO[];
      }>(`/api/clientes/${id}/documentos`, { cache: "no-store" });
      setDocumentos(res.ok && res.data?.documentos ? res.data.documentos : []);
    } finally {
      setLoadingDocs(false);
    }
  }, []);

  useEffect(() => {
    if (!clienteId) return;
    let active = true;
    void Promise.all([
      fetchJsonSafe<{ cliente?: CarteiraClienteDTO }>(
        `/api/clientes/${clienteId}`,
        { cache: "no-store" }
      ),
      fetchJsonSafe<{ mensagens?: ChatItemDTO[] }>(
        `/api/clientes/${clienteId}/chat`,
        { cache: "no-store" }
      ),
      fetchJsonSafe<{ documentos?: DocumentoOperacionalDTO[] }>(
        `/api/clientes/${clienteId}/documentos`,
        { cache: "no-store" }
      ),
      fetchJsonSafe<{ atendimentos?: ClienteAtendimentoHistoricoDTO[] }>(
        `/api/clientes/${clienteId}/atendimentos`,
        { cache: "no-store" }
      ),
    ]).then(([clRes, msgRes, docRes, visRes]) => {
      if (!active) return;
      setDrawerTab(initialTab);
      setDrawerFeedback(null);
      setPreviewDoc(null);
      setNovaMensagem("");
      setAnexoArquivo(null);
      setSensivelData(null);
      setSensivelMfaRequired(false);
      setNovaSenhaGov("");
      setResumoIa(null);
      setResumoIaErro(null);
      setAnaliseDoc(null);
      setAnaliseDocErro(null);
      setAnalisandoDocId(null);
      setLoadingCliente(false);
      if (clRes.ok && clRes.data?.cliente) {
        setCliente(clRes.data.cliente);
        populateEditForm(clRes.data.cliente);
        const benBase =
          clRes.data.cliente.beneficios_avaliados?.[0] ??
          clRes.data.cliente.beneficio_interesse ??
          null;
        setBeneficioAuditoria(mapClienteBeneficioToChecklist(benBase));
      } else {
        setCliente(null);
      }
      setMensagens(
        msgRes.ok && msgRes.data?.mensagens ? msgRes.data.mensagens : []
      );
      setDocumentos(
        docRes.ok && docRes.data?.documentos ? docRes.data.documentos : []
      );
      setVisitas(
        visRes.ok && visRes.data?.atendimentos ? visRes.data.atendimentos : []
      );
    });
    return () => {
      active = false;
    };
  }, [clienteId, initialTab, populateEditForm]);

  useEffect(() => {
    if (!clienteId) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clienteId, onClose]);

  if (!clienteId) return null;

  async function copyToClipboard(
    text: string,
    field: "nome" | "cpf" | "rep_cpf" | "gov"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard indisponivel
    }
  }

  async function uploadClienteFile(
    id: string,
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
      upload?: {
        signedUrl: string;
        method: "PUT";
        uploadMode: "supabase-multipart" | "raw-put";
        headers?: Record<string, string>;
      };
      error?: string;
    }>("/api/documentos/upload-init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cliente_id: id,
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
    const upload = initRes.data?.upload;
    if (!initRes.ok || !docId || !upload?.signedUrl) {
      return {
        ok: false,
        error: initRes.data?.error ?? "Falha ao iniciar upload do arquivo.",
      };
    }

    let uploadBody: BodyInit;
    if (upload.uploadMode === "supabase-multipart") {
      const formData = new FormData();
      formData.append("cacheControl", "3600");
      formData.append("", file);
      uploadBody = formData;
    } else {
      uploadBody = file;
    }

    let putRes: Response;
    try {
      putRes = await fetch(upload.signedUrl, {
        method: upload.method ?? "PUT",
        headers: upload.headers,
        body: uploadBody,
      });
    } catch {
      return {
        ok: false,
        error: "Erro de rede ao transferir arquivo para o Storage.",
      };
    }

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
        error:
          confirmRes.data?.error ?? "Falha ao validar integridade do arquivo.",
      };
    }

    return { ok: true };
  }

  function handleOpenDocumento(doc: DocumentoOperacionalDTO) {
    setDrawerFeedback(null);
    setPreviewDoc(doc);
  }

  function handleStandaloneUpload(file: File) {
    if (!clienteId) return;
    setUploadingStandalone(true);
    setDrawerFeedback(null);
    void uploadClienteFile(clienteId, file, null).then(async (up) => {
      setUploadingStandalone(false);
      if (folderFileInputRef.current) folderFileInputRef.current.value = "";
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
        await loadDocumentos(clienteId);
      }
    });
  }

  function handleMsgDrop(e: DragEvent<HTMLFormElement>) {
    e.preventDefault();
    setDraggingMsgFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) setAnexoArquivo(file);
  }

  function handleFolderDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDraggingFolderFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleStandaloneUpload(file);
  }

  async function handleSendMensagem(e: FormEvent) {
    e.preventDefault();
    if (!clienteId || !novaMensagem.trim()) return;
    setEnviandoMsg(true);
    setDrawerFeedback(null);
    try {
      const res = await fetchJsonSafe<{
        mensagem?: ChatItemDTO;
        error?: string;
      }>(`/api/clientes/${clienteId}/chat`, {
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
          text: res.data?.error ?? "Falha ao registrar atualizacao.",
        });
        return;
      }

      if (anexoArquivo) {
        const up = await uploadClienteFile(
          clienteId,
          anexoArquivo,
          res.data.mensagem.id
        );
        if (!up.ok) {
          setDrawerFeedback({
            tone: "error",
            text: `Atualizacao salva, mas o anexo falhou: ${up.error ?? "erro"}`,
          });
        } else {
          setDrawerFeedback({
            tone: "success",
            text: "Atualizacao e arquivo anexado registrados com sucesso.",
          });
        }
        setAnexoArquivo(null);
        if (msgFileInputRef.current) msgFileInputRef.current.value = "";
        await loadDocumentos(clienteId);
      } else {
        setDrawerFeedback({
          tone: "success",
          text: "Atualizacao registrada no historico do cliente.",
        });
      }

      setNovaMensagem("");
      await loadMensagens(clienteId);
      onUpdated?.();
    } finally {
      setEnviandoMsg(false);
    }
  }

  async function handleRevealSensivel() {
    if (!clienteId) return;
    setSensivelLoading(true);
    setSensivelMfaRequired(false);
    setDrawerFeedback(null);
    try {
      const res = await fetchJsonSafe<{
        cpf?: string;
        representante_cpf?: string | null;
        possui_senha_gov?: boolean;
        pode_ver_senha_gov?: boolean;
        senha_gov?: string | null;
        vault_unavailable?: boolean;
        code?: string;
        error?: string;
      }>(`/api/clientes/${clienteId}/sensivel`, { cache: "no-store" });

      if (!res.ok) {
        if (res.data?.code === "MFA_REQUIRED") {
          setSensivelMfaRequired(true);
        } else {
          setDrawerFeedback({
            tone: "error",
            text: res.data?.error ?? "Não foi possível revelar os dados.",
          });
        }
        return;
      }

      if (res.data?.cpf) {
        setSensivelData({
          cpf: res.data.cpf,
          representante_cpf: res.data.representante_cpf ?? null,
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
    if (!clienteId || !novaSenhaGov.trim()) return;
    setSavingSenhaGov(true);
    setDrawerFeedback(null);
    try {
      const res = await fetchJsonSafe<{ error?: string; code?: string }>(
        `/api/clientes/${clienteId}/sensivel`,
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
      onUpdated?.();
    } finally {
      setSavingSenhaGov(false);
    }
  }

  async function handleSaveFicha(e: FormEvent) {
    e.preventDefault();
    if (!clienteId) return;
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
      }>(`/api/clientes/${clienteId}`, {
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
          beneficios_avaliados: editBeneficiosAvaliados,
          contrato_assinado: editContratoAssinado,
          procuracao_assinada: editProcuracaoAssinada,
          cadunico_status: editCadStatus,
          cadunico_ultima_atualizacao:
            editCadStatus === "possui" ? editCadData || null : null,
          indicador_id: editIndModo === "fixo" ? editIndId || null : null,
          indicador_avulso:
            editIndModo === "avulso" ? editIndAvulso.trim() || null : null,
          cid_principal: editCidPrincipal.trim() || null,
          cids_secundarios: parseCidsList(editCidsSecRaw),
          observacoes_gerais: editObs.trim() || null,
          sem_indicador: editIndModo === "nenhum",
          possui_representante: editPossuiRep,
          representante_tipo: editPossuiRep ? editRepTipo : null,
          representante_nome: editPossuiRep
            ? normalizeUpperName(editRepNome)
            : null,
          representante_vinculo: editPossuiRep
            ? editRepVinculo.trim() || null
            : null,
          ...(editPossuiRep && editRepCpf.replace(/\D/g, "").length > 0
            ? { representante_cpf: editRepCpf }
            : {}),
          govbr_situacao: editGovSituacao,
          govbr_observacao: editGovObs.trim() || null,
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
        setCliente((prev) =>
          prev ? { ...prev, ...res.data?.cliente } : prev
        );
      }

      setDrawerFeedback({
        tone: "success",
        text: "Ficha do cliente atualizada e auditada com sucesso.",
      });
      onUpdated?.();
    } finally {
      setSavingFicha(false);
    }
  }

  async function handleGerarResumoIa() {
    if (!clienteId || resumoIaLoading) return;
    setResumoIaLoading(true);
    setResumoIaErro(null);
    try {
      const res = await fetchJsonSafe<ResumoHistoricoResult & { error?: string }>(
        `/api/clientes/${clienteId}/ia/resumo`,
        { method: "POST" }
      );
      if (!res.ok || !res.data?.resumo) {
        setResumoIaErro(
          res.data?.error ?? "Falha ao gerar resumo com IA."
        );
        return;
      }
      setResumoIa(res.data);
    } finally {
      setResumoIaLoading(false);
    }
  }

  async function handleCopiarWaResumo() {
    const msg = resumoIa?.resumo.mensagem_whatsapp_sugerida;
    if (!msg) return;
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedWaMsg(true);
      setTimeout(() => setCopiedWaMsg(false), 1800);
    } catch {
      // Clipboard indisponivel
    }
  }

  async function handleAnalisarDocumentoIa(
    doc: DocumentoOperacionalDTO,
    force = false
  ) {
    if (analisandoDocId || auditandoPasta) return;
    setAnalisandoDocId(doc.id);
    setAnaliseDocErro(null);
    try {
      const res = await fetchJsonSafe<
        AnaliseDocumentoResult & { error?: string }
      >(`/api/documentos/${doc.id}/ia/analisar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force }),
      });
      if (!res.ok || !res.data?.analise) {
        setAnaliseDocErro(
          res.data?.error ?? "Falha ao analisar este documento com IA."
        );
        return;
      }
      setAnaliseDoc(res.data);
      const analiseSalva = res.data.analise as unknown as Record<string, unknown>;
      const analisadoEm = res.data.analisado_em;
      setDocumentos((prev) =>
        prev.map((d) =>
          d.id === doc.id
            ? {
                ...d,
                ia_analise_json: analiseSalva,
                ia_analisado_em: analisadoEm,
              }
            : d
        )
      );
    } finally {
      setAnalisandoDocId(null);
    }
  }

  async function handleAuditarPastaCompleta(forceReanalise = false) {
    if (!clienteId || auditandoPasta || analisandoDocId) return;
    const alvos = documentos.filter((d) => {
      if (forceReanalise) return true;
      if (!d.ia_analise_json) return true;
      return !analiseDocumentoOutputSchema.safeParse(d.ia_analise_json).success;
    });
    if (alvos.length === 0) {
      setDrawerFeedback({
        tone: "success",
        text: "Todos os arquivos desta pasta ja estao auditados.",
      });
      return;
    }

    setAuditandoPasta(true);
    setAnaliseDocErro(null);
    setDrawerFeedback(null);
    setAuditProgresso({ atual: 0, total: alvos.length });

    let falhas = 0;
    try {
      for (let i = 0; i < alvos.length; i++) {
        const doc = alvos[i];
        setAuditProgresso({ atual: i + 1, total: alvos.length });
        const res = await fetchJsonSafe<
          AnaliseDocumentoResult & { error?: string }
        >(`/api/documentos/${doc.id}/ia/analisar`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ force: forceReanalise }),
        });
        if (res.ok && res.data?.analise) {
          const analiseSalva = res.data.analise as unknown as Record<
            string,
            unknown
          >;
          const analisadoEm = res.data.analisado_em;
          setDocumentos((prev) =>
            prev.map((d) =>
              d.id === doc.id
                ? {
                    ...d,
                    ia_analise_json: analiseSalva,
                    ia_analisado_em: analisadoEm,
                  }
                : d
            )
          );
        } else {
          falhas++;
          setAnaliseDocErro(
            res.data?.error ??
              `Falha ao analisar ${doc.nome_original}.`
          );
        }
      }

      if (falhas === 0) {
        setDrawerFeedback({
          tone: "success",
          text: `Auditoria concluida em ${alvos.length} arquivo(s). Confira o checklist e alertas abaixo.`,
        });
      }
    } finally {
      setAuditandoPasta(false);
      setAuditProgresso(null);
    }
  }

  async function handleBaixarPacoteZip() {
    if (!clienteId || gerandoZip) return;
    setGerandoZip(true);
    setAnaliseDocErro(null);
    try {
      const response = await fetch(
        `/api/clientes/${clienteId}/documentos/pacote-zip`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ beneficio: beneficioAuditoria }),
        }
      );
      if (!response.ok) {
        const errData = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setAnaliseDocErro(
          errData.error ?? "Falha ao gerar o pacote ZIP organizado."
        );
        return;
      }

      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] ?? "DOCUMENTOS_ORGANIZADOS.zip";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setDrawerFeedback({
        tone: "success",
        text: `Pacote ${filename} baixado com sucesso.`,
      });
    } finally {
      setGerandoZip(false);
    }
  }

  async function handleCopiarWaPendencias(texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiedWaPendencias(true);
      setTimeout(() => setCopiedWaPendencias(false), 1800);
    } catch {
      // Clipboard indisponivel
    }
  }

  async function handleAplicarCidsNaFicha() {
    if (!clienteId || !analiseDoc || aplicandoCids) return;
    const extraPrincipal = analiseDoc.analise.cid_principal;
    const extraSecundarios = analiseDoc.analise.cids_secundarios ?? [];
    if (!extraPrincipal && extraSecundarios.length === 0) return;

    const nextPrincipal =
      (cliente?.cid_principal?.trim() || extraPrincipal || "").trim() || null;

    const mergedSec = new Set<string>(
      (cliente?.cids_secundarios ?? []).map((c) => c.trim().toUpperCase())
    );
    if (
      extraPrincipal &&
      nextPrincipal &&
      extraPrincipal.toUpperCase() !== nextPrincipal.toUpperCase()
    ) {
      mergedSec.add(extraPrincipal.toUpperCase());
    }
    for (const c of extraSecundarios) {
      const up = c.trim().toUpperCase();
      if (up && up !== nextPrincipal?.toUpperCase()) {
        mergedSec.add(up);
      }
    }

    const cidsSecArray = Array.from(mergedSec);
    setAplicandoCids(true);
    setDrawerFeedback(null);
    try {
      const res = await fetchJsonSafe<{
        cliente?: CarteiraClienteDTO;
        error?: string;
      }>(`/api/clientes/${clienteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cid_principal: nextPrincipal,
          cids_secundarios: cidsSecArray,
        }),
      });
      if (!res.ok) {
        setDrawerFeedback({
          tone: "error",
          text: res.data?.error ?? "Falha ao aplicar CIDs na ficha.",
        });
        return;
      }
      if (res.data?.cliente) {
        setCliente((prev) =>
          prev ? { ...prev, ...res.data?.cliente } : prev
        );
      }
      setEditCidPrincipal(nextPrincipal ?? "");
      setEditCidsSecRaw(cidsSecArray.join(", "));
      setDrawerFeedback({
        tone: "success",
        text: "CIDs extraidos do documento aplicados na ficha do cliente.",
      });
      onUpdated?.();
    } finally {
      setAplicandoCids(false);
    }
  }

  async function handleSalvarAnaliseComoAtualizacao() {
    if (!clienteId || !analiseDoc || salvandoAnaliseChat) return;
    const { analise, documento } = analiseDoc;
    const linhas = [
      `**Análise de documento (${analise.tipo_documento})** — ${documento.nome_original}`,
      analise.data_documento ? `- Data do documento: ${analise.data_documento}` : null,
      analise.cid_principal
        ? `- CID principal: ${analise.cid_principal}${analise.cids_secundarios.length > 0 ? ` | Secundários: ${analise.cids_secundarios.join(", ")}` : ""}`
        : null,
      analise.beneficio_sugerido
        ? `- Benefício compatível (sugestão): ${analise.beneficio_sugerido}`
        : null,
      `- Resumo técnico: ${analise.resumo_tecnico}`,
      analise.pendencias_identificadas.length > 0
        ? `- Pendências: ${analise.pendencias_identificadas.join("; ")}`
        : null,
    ].filter(Boolean);

    setSalvandoAnaliseChat(true);
    setDrawerFeedback(null);
    try {
      const res = await fetchJsonSafe<{ error?: string }>(
        `/api/clientes/${clienteId}/chat`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mensagem: linhas.join("\n"),
            tag_atendimento: "atendimento",
          }),
        }
      );
      if (!res.ok) {
        setDrawerFeedback({
          tone: "error",
          text: res.data?.error ?? "Falha ao salvar resumo nas atualizações.",
        });
        return;
      }
      await loadMensagens(clienteId);
      setDrawerFeedback({
        tone: "success",
        text: "Resumo técnico salvo nas Atualizações do cliente.",
      });
      onUpdated?.();
    } finally {
      setSalvandoAnaliseChat(false);
    }
  }

  const auditoriaPasta = cliente
    ? auditarPastaPorBeneficio({
        clienteNome: cliente.nome_completo,
        beneficio: beneficioAuditoria,
        documentos: documentos.map((d) => {
          const parsed = d.ia_analise_json
            ? analiseDocumentoOutputSchema.safeParse(d.ia_analise_json)
            : null;
          return {
            id: d.id,
            nome_original: d.nome_original,
            analise: parsed?.success ? parsed.data : null,
          };
        }),
      })
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        cliente ? `Registros de ${cliente.nome_completo}` : "Registros do cliente"
      }
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/55"
    >
      <button
        type="button"
        aria-label="Fechar registros"
        onClick={onClose}
        className="flex-1"
      />
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="min-w-0">
            <div className="relative inline-block max-w-full">
              {cliente ? (
                <button
                  type="button"
                  onClick={() => void copyToClipboard(cliente.nome_completo, "nome")}
                  title="Clique para copiar o nome"
                  className="max-w-full truncate text-left text-base font-semibold text-[var(--text-primary)] transition hover:text-[var(--brand-text)]"
                >
                  {cliente.nome_completo}
                </button>
              ) : (
                <h3 className="truncate text-base font-semibold text-[var(--text-primary)]">
                  {loadingCliente ? "Carregando cliente..." : "Registros do Cliente"}
                </h3>
              )}
              {copiedField === "nome" ? (
                <span
                  role="status"
                  className="pointer-events-none absolute -top-6 left-0 z-30 whitespace-nowrap rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-md"
                >
                  Copiado!
                </span>
              ) : null}
            </div>
            {cliente ? (
              <>
                <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <span>{cliente.cpf_mascarado}</span>
                  {cliente.cid_principal ? (
                    <span>· CID Principal: {cliente.cid_principal}</span>
                  ) : null}
                  {cliente.telefone ? (
                    <>
                      <span>· {formatPhoneInput(cliente.telefone)}</span>
                      {buildWhatsAppUrl(cliente.telefone) ? (
                        <a
                          href={buildWhatsAppUrl(cliente.telefone)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Abrir conversa no WhatsApp"
                          aria-label={`Abrir WhatsApp de ${cliente.nome_completo}`}
                          className="inline-flex items-center text-emerald-500 transition hover:text-emerald-400"
                        >
                          <IconWhatsApp className="h-3.5 w-3.5" />
                        </a>
                      ) : null}
                    </>
                  ) : null}
                </p>
                {cliente.possui_representante && cliente.representante_nome ? (
                  <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                    <IconUserCheck className="h-3.5 w-3.5 text-[var(--brand-text)]" />
                    <span>
                      {getRepresentanteTipoLabel(cliente.representante_tipo)}:{" "}
                      <strong>{cliente.representante_nome}</strong>
                      {cliente.representante_cpf_mascarado
                        ? ` (${cliente.representante_cpf_mascarado})`
                        : ""}
                    </span>
                  </p>
                ) : null}
                {cliente.contrato_assinado || cliente.procuracao_assinada ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {cliente.contrato_assinado ? (
                      <Badge tone="success">
                        Contrato assinado
                        {cliente.contrato_assinado_em
                          ? ` (${new Date(cliente.contrato_assinado_em).toLocaleDateString("pt-BR")})`
                          : ""}
                      </Badge>
                    ) : null}
                    {cliente.procuracao_assinada ? (
                      <Badge tone="success">
                        Procuração assinada
                        {cliente.procuracao_assinada_em
                          ? ` (${new Date(cliente.procuracao_assinada_em).toLocaleDateString("pt-BR")})`
                          : ""}
                      </Badge>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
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
            Atualizações ({mensagens.length})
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
              setDrawerTab("visitas");
              setDrawerFeedback(null);
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              drawerTab === "visitas"
                ? "bg-[var(--brand-soft)] text-[var(--brand-text)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            Visitas ({visitas.length})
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
            Registros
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
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)]/30 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      Resumo inteligente do histórico
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Consolida atualizações, visitas e arquivos sem enviar CPF ou senha Gov.br.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={resumoIaLoading}
                    onClick={() => void handleGerarResumoIa()}
                  >
                    {resumoIaLoading
                      ? "Resumindo..."
                      : resumoIa
                        ? "Atualizar resumo IA"
                        : "Resumir histórico com IA"}
                  </Button>
                </div>

                {resumoIaErro ? (
                  <Alert tone="error" className="mt-3 text-xs">
                    {resumoIaErro}
                  </Alert>
                ) : null}

                {resumoIa ? (
                  <div className="mt-3 space-y-3 border-t border-[var(--border-subtle)] pt-3 text-xs">
                    <div>
                      <p className="font-semibold text-[var(--text-primary)]">
                        Visão geral
                      </p>
                      <p className="mt-0.5 text-[var(--text-secondary)]">
                        {resumoIa.resumo.visao_geral}
                      </p>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2.5">
                        <p className="text-[11px] font-semibold text-emerald-400">
                          Já realizado
                        </p>
                        {resumoIa.resumo.pontos_concluidos.length > 0 ? (
                          <ul className="mt-1 list-disc space-y-1 pl-4 text-[11px] text-[var(--text-secondary)]">
                            {resumoIa.resumo.pontos_concluidos.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                            Sem marcos concluídos registrados.
                          </p>
                        )}
                      </div>

                      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2.5">
                        <p className="text-[11px] font-semibold text-amber-400">
                          Pendências
                        </p>
                        {resumoIa.resumo.pendencias.length > 0 ? (
                          <ul className="mt-1 list-disc space-y-1 pl-4 text-[11px] text-[var(--text-secondary)]">
                            {resumoIa.resumo.pendencias.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                            Nenhuma pendência evidente no histórico.
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2.5">
                      <p className="text-[11px] font-semibold text-[var(--brand-text)]">
                        Próximo passo sugerido
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                        {resumoIa.resumo.proximo_passo_sugerido}
                      </p>
                    </div>

                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold text-[var(--text-primary)]">
                          Sugestão de mensagem para WhatsApp
                        </p>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleCopiarWaResumo()}
                        >
                          {copiedWaMsg ? "Copiada!" : "Copiar mensagem"}
                        </Button>
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap text-[11px] text-[var(--text-secondary)]">
                        {resumoIa.resumo.mensagem_whatsapp_sugerida}
                      </p>
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                      <span>
                        Baseado em {resumoIa.contexto.mensagens_lidas} atualizações,{" "}
                        {resumoIa.contexto.visitas_lidas} visitas e{" "}
                        {resumoIa.contexto.documentos_listados} arquivos.
                      </span>
                      <button
                        type="button"
                        onClick={() => setResumoIa(null)}
                        className="hover:text-[var(--text-primary)] hover:underline"
                      >
                        Ocultar resumo
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>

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
                    Registrar atualizacao (ou arraste um arquivo aqui)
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
                  placeholder="Escreva uma atualizacao, checklist ou observacao do atendimento..."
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
                      Anexar arquivo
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
                    {enviandoMsg ? "Registrando..." : "Salvar atualizacao"}
                  </Button>
                </div>
              </form>

              {loadingMsgs ? (
                <p className="text-xs text-[var(--text-muted)]">
                  Carregando historico...
                </p>
              ) : mensagens.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-muted)]">
                  Nenhuma atualizacao registrada ainda para este cliente.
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
                            {new Date(msg.criado_em).toLocaleString("pt-BR")}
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
                                onClick={() => handleOpenDocumento(doc)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1 text-xs font-medium text-[var(--brand-text)] hover:border-[var(--brand-primary)]"
                              >
                                <IconFileText className="h-3.5 w-3.5 shrink-0" />
                                <span>{doc.nome_original}</span>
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

              {auditoriaPasta && documentos.length > 0 ? (
                <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)]/35 p-4 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-[var(--text-primary)]">
                        Auditoria e Pacote ZIP por Benefício
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Conferência automática na ordem do protocolo INSS (RG, assinatura a rogo, CadÚnico, laudos e titularidade).
                      </p>
                    </div>
                    <Badge
                      tone={
                        auditoriaPasta.total_divergentes > 0
                          ? "danger"
                          : auditoriaPasta.obrigatorios_presentes ===
                              auditoriaPasta.obrigatorios_total
                            ? "success"
                            : "warning"
                      }
                    >
                      Obrigatórios: {auditoriaPasta.obrigatorios_presentes}/
                      {auditoriaPasta.obrigatorios_total}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={beneficioAuditoria}
                      onChange={(e) =>
                        setBeneficioAuditoria(
                          e.target.value as BeneficioChecklistKey
                        )
                      }
                      className="min-w-[240px] flex-1 text-xs"
                    >
                      {BENEFICIO_CHECKLIST_KEYS.map((key) => (
                        <option key={key} value={key}>
                          {BENEFICIO_CHECKLISTS[key].titulo}
                        </option>
                      ))}
                    </Select>
                    <Button
                      type="button"
                      size="sm"
                      disabled={auditandoPasta || analisandoDocId !== null}
                      onClick={() =>
                        void handleAuditarPastaCompleta(
                          auditoriaPasta.total_pendentes_analise === 0
                        )
                      }
                    >
                      {auditandoPasta && auditProgresso
                        ? `Auditando ${auditProgresso.atual}/${auditProgresso.total}...`
                        : auditoriaPasta.total_pendentes_analise > 0
                          ? `Auditar pasta (${auditoriaPasta.total_pendentes_analise} pendente${auditoriaPasta.total_pendentes_analise > 1 ? "s" : ""})`
                          : "Reauditar pasta"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={gerandoZip || auditandoPasta}
                      onClick={() => void handleBaixarPacoteZip()}
                      title={`Baixar ${auditoriaPasta.zipFilename}`}
                    >
                      {gerandoZip ? "Gerando ZIP..." : "Baixar ZIP organizado"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void handleCopiarWaPendencias(
                          auditoriaPasta.mensagem_whatsapp_pendencias
                        )
                      }
                    >
                      {copiedWaPendencias
                        ? "Copiado!"
                        : "Copiar pendências para WhatsApp"}
                    </Button>
                  </div>

                  {auditoriaPasta.alertas.length > 0 ? (
                    <div className="space-y-1.5">
                      {auditoriaPasta.alertas.map((al, idx) => (
                        <div
                          key={idx}
                          className={`rounded-lg border p-2.5 text-[11px] ${
                            al.severidade === "critico"
                              ? "border-red-500/40 bg-red-500/10 text-red-200"
                              : al.severidade === "atencao"
                                ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                                : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)]"
                          }`}
                        >
                          <p className="font-semibold">{al.titulo}</p>
                          <p className="mt-0.5 opacity-90">{al.detalhe}</p>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <details className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2.5">
                    <summary className="cursor-pointer text-[11px] font-semibold text-[var(--text-primary)]">
                      Ver checklist numerado ({auditoriaPasta.zipFilename})
                    </summary>
                    <ul className="mt-2 space-y-1 text-[11px]">
                      {auditoriaPasta.slots.map((slot) => (
                        <li
                          key={slot.key}
                          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)]/50 pb-1 last:border-0"
                        >
                          <span className="text-[var(--text-secondary)]">
                            <strong className="font-mono text-[var(--text-primary)]">
                              {String(slot.ordem).padStart(2, "0")}.
                            </strong>{" "}
                            {slot.label}
                            {!slot.obrigatorio ? (
                              <span className="ml-1 text-[10px] text-[var(--text-muted)]">
                                (Opcional)
                              </span>
                            ) : null}
                          </span>
                          <span className="flex items-center gap-1.5">
                            {slot.status === "presente" ? (
                              <Badge tone="success">
                                OK ({slot.documentos.length})
                              </Badge>
                            ) : slot.status === "faltando" ? (
                              <Badge tone="danger">Faltando</Badge>
                            ) : (
                              <Badge tone="neutral">Opcional</Badge>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                </div>
              ) : null}

              {analiseDocErro ? (
                <Alert tone="error" className="text-xs">
                  {analiseDocErro}
                </Alert>
              ) : null}

              {analiseDoc ? (
                <div
                  className={`space-y-3 rounded-xl border p-4 text-xs ${
                    analiseDoc.analise.titularidade_status === "divergente"
                      ? "border-red-500/60 bg-red-950/20"
                      : "border-[var(--brand-primary)]/40 bg-[var(--surface-muted)]/40"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--text-primary)]">
                        Leitura inteligente: {analiseDoc.documento.nome_original}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {analiseDoc.analise.titularidade_status ===
                        "divergente" ? (
                          <Badge tone="danger">Titular divergente</Badge>
                        ) : analiseDoc.analise.titularidade_status ===
                          "familiar_ou_representante" ? (
                          <Badge tone="brand">
                            Familiar / Representante
                            {analiseDoc.analise.vinculo_identificado
                              ? ` (${analiseDoc.analise.vinculo_identificado})`
                              : ""}
                          </Badge>
                        ) : analiseDoc.analise.titularidade_status ===
                          "compativel" ? (
                          <Badge tone="success">Titular confirmado</Badge>
                        ) : (
                          <Badge tone="warning">Titular não identificado</Badge>
                        )}
                        <Badge tone="brand">
                          {analiseDoc.analise.tipo_documento}
                        </Badge>
                        {analiseDoc.analise.data_documento ? (
                          <Badge tone="neutral">
                            Data: {analiseDoc.analise.data_documento}
                          </Badge>
                        ) : null}
                        {analiseDoc.analise.beneficio_sugerido ? (
                          <Badge tone="success">
                            Sugestão: {analiseDoc.analise.beneficio_sugerido}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAnaliseDoc(null)}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline"
                    >
                      Fechar
                    </button>
                  </div>

                  {analiseDoc.analise.titularidade_status === "divergente" ? (
                    <Alert tone="error" className="text-xs">
                      <p className="font-semibold">
                        ALERTA: Este documento parece pertencer a outra pessoa!
                      </p>
                      <p className="mt-0.5">
                        {analiseDoc.analise.titular_identificado
                          ? `Titular no arquivo: ${analiseDoc.analise.titular_identificado}. `
                          : ""}
                        {analiseDoc.analise.titularidade_justificativa}
                      </p>
                      <p className="mt-1 text-[11px] opacity-90">
                        As ações de aplicar CIDs na ficha e salvar nas
                        atualizações foram bloqueadas para evitar contaminação
                        dos dados deste cliente.
                      </p>
                    </Alert>
                  ) : analiseDoc.analise.titularidade_status ===
                    "nao_identificado" ? (
                    <Alert tone="warning" className="text-xs">
                      Não foi possível identificar o nome do titular neste
                      arquivo. Confira visualmente antes de aplicar dados na
                      ficha.
                    </Alert>
                  ) : null}

                  {analiseDoc.analise.cid_principal ||
                  analiseDoc.analise.cids_secundarios.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                        CIDs identificados:
                      </span>
                      {analiseDoc.analise.cid_principal ? (
                        <Badge tone="brand">
                          Principal: {analiseDoc.analise.cid_principal}
                        </Badge>
                      ) : null}
                      {analiseDoc.analise.cids_secundarios.map((cid) => (
                        <Badge key={cid} tone="neutral">
                          {cid}
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Nenhum código CID-10 legível encontrado neste arquivo.
                    </p>
                  )}

                  {analiseDoc.analise.segmentos_paginas &&
                  analiseDoc.analise.segmentos_paginas.length > 1 ? (
                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2.5 text-[11px]">
                      <p className="font-semibold text-[var(--text-primary)]">
                        Separação automática de páginas no ZIP (
                        {analiseDoc.analise.segmentos_paginas.length} partes)
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {analiseDoc.analise.segmentos_paginas.map((seg, i) => (
                          <Badge key={i} tone="neutral">
                            {seg.categoria.toUpperCase()} (pág.{" "}
                            {seg.pagina_inicio === seg.pagina_fim
                              ? seg.pagina_inicio
                              : `${seg.pagina_inicio}-${seg.pagina_fim}`}
                            )
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div>
                    <p className="text-[11px] font-semibold text-[var(--text-primary)]">
                      Resumo técnico
                    </p>
                    <p className="mt-0.5 text-[var(--text-secondary)]">
                      {analiseDoc.analise.resumo_tecnico}
                    </p>
                  </div>

                  {analiseDoc.analise.pendencias_identificadas.length > 0 ? (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5">
                      <p className="text-[11px] font-semibold text-amber-400">
                        Pontos de atenção / Pendências
                      </p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-[var(--text-secondary)]">
                        {analiseDoc.analise.pendencias_identificadas.map(
                          (item, idx) => (
                            <li key={idx}>{item}</li>
                          )
                        )}
                      </ul>
                    </div>
                  ) : null}

                  {analiseDoc.analise.titularidade_status !== "divergente" ? (
                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-2.5">
                      {analiseDoc.analise.cid_principal ||
                      analiseDoc.analise.cids_secundarios.length > 0 ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={aplicandoCids}
                          onClick={() => void handleAplicarCidsNaFicha()}
                        >
                          {aplicandoCids
                            ? "Aplicando..."
                            : "Aplicar CIDs na Ficha"}
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={salvandoAnaliseChat}
                        onClick={() =>
                          void handleSalvarAnaliseComoAtualizacao()
                        }
                      >
                        {salvandoAnaliseChat
                          ? "Salvando..."
                          : "Salvar resumo nas Atualizações"}
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}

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
                  {documentos.map((doc) => {
                    const cachedParsed = doc.ia_analise_json
                      ? analiseDocumentoOutputSchema.safeParse(
                          doc.ia_analise_json
                        )
                      : null;
                    const cached = cachedParsed?.success
                      ? cachedParsed.data
                      : null;
                    return (
                      <li
                        key={doc.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="inline-flex min-w-0 items-center gap-1.5 truncate font-semibold text-[var(--text-primary)]">
                              <IconFileText className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                              <span className="truncate">{doc.nome_original}</span>
                            </p>
                            {cached ? (
                              <>
                                <Badge
                                  tone={
                                    cached.titularidade_status === "divergente"
                                      ? "danger"
                                      : cached.titularidade_status ===
                                          "familiar_ou_representante"
                                        ? "brand"
                                        : cached.titularidade_status ===
                                            "compativel"
                                          ? "success"
                                          : "warning"
                                  }
                                >
                                  {cached.titularidade_status === "divergente"
                                    ? "Titular divergente"
                                    : cached.titularidade_status ===
                                        "familiar_ou_representante"
                                      ? `Complemento (${cached.vinculo_identificado || "Familiar/Rep."})`
                                      : cached.tipo_documento}
                                </Badge>
                              </>
                            ) : null}
                          </div>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            {formatFileSize(doc.tamanho_bytes)} · Enviado por{" "}
                            {doc.enviado_por_nome} em{" "}
                            {new Date(doc.criado_em).toLocaleDateString("pt-BR")}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={
                              analisandoDocId !== null || auditandoPasta
                            }
                            onClick={() =>
                              void handleAnalisarDocumentoIa(
                                doc,
                                Boolean(cached)
                              )
                            }
                          >
                            {analisandoDocId === doc.id
                              ? "Analisando..."
                              : cached
                                ? "Reanalisar"
                                : "Analisar com IA"}
                          </Button>
                          {cached ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                setAnaliseDoc({
                                  analise: cached,
                                  documento: {
                                    id: doc.id,
                                    nome_original: doc.nome_original,
                                    cliente_id: doc.cliente_id,
                                  },
                                  analisado_em:
                                    doc.ia_analisado_em ?? doc.atualizado_em,
                                  from_cache: true,
                                })
                              }
                            >
                              Ver análise
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => handleOpenDocumento(doc)}
                          >
                            Visualizar
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : drawerTab === "visitas" ? (
            <div className="space-y-3">
              <div>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Histórico de Visitas e Atendimentos
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Passagens pela recepção e atendimentos comerciais com tempos
                  de espera e duração.
                </p>
              </div>
              {visitas.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-muted)]">
                  Nenhuma visita registrada para este cliente ainda.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {visitas.map((v) => {
                    const waitMs = v.iniciou_atendimento_em
                      ? Date.parse(v.iniciou_atendimento_em) -
                        Date.parse(v.chegou_em)
                      : null;
                    const durMs =
                      v.iniciou_atendimento_em && v.finalizou_atendimento_em
                        ? Date.parse(v.finalizou_atendimento_em) -
                          Date.parse(v.iniciou_atendimento_em)
                        : null;
                    const statusTone =
                      v.status === "atendido" || v.status === "concluido"
                        ? "success"
                        : v.status === "cancelado"
                          ? "danger"
                          : v.status === "em_atendimento"
                            ? "brand"
                            : "warning";
                    const statusLabel =
                      v.status === "atendido" || v.status === "concluido"
                        ? "Atendido"
                        : v.status === "cancelado"
                          ? v.encerrado_automaticamente
                            ? "Encerrado (virada de dia)"
                            : "Cancelado"
                          : v.status === "em_atendimento"
                            ? "Em atendimento"
                            : "Aguardando";
                    return (
                      <div
                        key={v.id}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)]/35 p-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone={statusTone}>{statusLabel}</Badge>
                            <Badge tone="neutral">
                              {getMesaLabel(v.mesa_destino as MesaAtendimento)}
                            </Badge>
                            {v.beneficio_foco ? (
                              <Badge tone="brand">
                                {getBeneficioShortLabel(v.beneficio_foco)}
                              </Badge>
                            ) : null}
                          </div>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {new Date(v.chegou_em).toLocaleString("pt-BR", {
                              day: "2-digit",
                              month: "2-digit",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                          Atendente:{" "}
                          <strong className="text-[var(--text-primary)]">
                            {v.atendente_nome ?? "Não atribuído"}
                          </strong>
                          {waitMs !== null
                            ? ` · Espera: ${formatDurationMs(waitMs)}`
                            : ""}
                          {durMs !== null
                            ? ` · Duração: ${formatDurationMs(durMs)}`
                            : ""}
                        </p>
                        {v.resumo_atendimento ? (
                          <p className="mt-1.5 whitespace-pre-wrap rounded-lg bg-[var(--surface-card)]/70 p-2 text-[11px] text-[var(--text-secondary)]">
                            {v.resumo_atendimento}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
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
                        Exige MFA verificado (aal2). Todo acesso e gravado em
                        auditoria.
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
                        Verificacao MFA (aal2) obrigatoria para visualizar CPF
                        completo e Senha Gov.br.
                      </span>
                      <Link href="/mfa" className="font-semibold underline">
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
                        <div className="mt-0.5 flex items-center gap-2">
                          <p className="font-mono text-sm font-semibold text-[var(--text-primary)]">
                            {sensivelData.cpf}
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              void copyToClipboard(sensivelData.cpf, "cpf")
                            }
                            className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--brand-primary)]"
                          >
                            {copiedField === "cpf" ? "Copiado!" : "Copiar"}
                          </button>
                        </div>
                      </div>
                      <div>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          Senha Gov.br
                        </span>
                        <div className="mt-0.5 flex items-center gap-2">
                          <p className="font-mono text-sm font-semibold text-[var(--text-primary)]">
                            {!sensivelData.pode_ver_senha_gov
                              ? "Restrito (admin/advogado/analista)"
                              : sensivelData.vault_unavailable
                                ? "Cofre nao configurado"
                                : sensivelData.senha_gov ?? "Nao cadastrada"}
                          </p>
                          {sensivelData.senha_gov ? (
                            <button
                              type="button"
                              onClick={() =>
                                void copyToClipboard(
                                  sensivelData.senha_gov ?? "",
                                  "gov"
                                )
                              }
                              className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--brand-primary)]"
                            >
                              {copiedField === "gov" ? "Copiado!" : "Copiar"}
                            </button>
                          ) : null}
                        </div>
                      </div>
                      {sensivelData.representante_cpf ? (
                        <div className="sm:col-span-2 border-t border-[var(--border-subtle)] pt-2">
                          <span className="text-[11px] text-[var(--text-muted)]">
                            CPF Completo do Representante / Curador
                          </span>
                          <div className="mt-0.5 flex items-center gap-2">
                            <p className="font-mono text-sm font-semibold text-[var(--text-primary)]">
                              {sensivelData.representante_cpf}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                void copyToClipboard(
                                  sensivelData.representante_cpf ?? "",
                                  "rep_cpf"
                                )
                              }
                              className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--brand-primary)]"
                            >
                              {copiedField === "rep_cpf"
                                ? "Copiado!"
                                : "Copiar"}
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>

                    {sensivelData.pode_ver_senha_gov ? (
                      <form
                        onSubmit={handleSaveSenhaGov}
                        className="flex flex-wrap items-end gap-2 border-t border-[var(--border-subtle)] pt-3"
                      >
                        <div className="min-w-[180px] flex-1">
                          <FieldLabel htmlFor="drawer-nova-senha-gov">
                            Cadastrar / atualizar senha Gov.br
                          </FieldLabel>
                          <Input
                            id="drawer-nova-senha-gov"
                            type="password"
                            autoComplete="new-password"
                            value={novaSenhaGov}
                            onChange={(e) => setNovaSenhaGov(e.target.value)}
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

              {cliente ? (
                <form onSubmit={handleSaveFicha} className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <FieldLabel htmlFor="drawer-edit-nome">
                        Nome completo
                      </FieldLabel>
                      <Input
                        id="drawer-edit-nome"
                        required
                        value={editNome}
                        onChange={(e) =>
                          setEditNome(e.target.value.toLocaleUpperCase("pt-BR"))
                        }
                        className="mt-1 uppercase"
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="drawer-edit-nasc">
                        Data de nascimento
                      </FieldLabel>
                      <Input
                        id="drawer-edit-nasc"
                        type="date"
                        value={editNasc}
                        onChange={(e) => setEditNasc(e.target.value)}
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="drawer-edit-benef">
                        Beneficio principal
                      </FieldLabel>
                      <Select
                        id="drawer-edit-benef"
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
                    <div className="sm:col-span-2 space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)]/35 p-3">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                        <input
                          type="checkbox"
                          checked={editPossuiRep}
                          onChange={(e) => setEditPossuiRep(e.target.checked)}
                          className="h-4 w-4 rounded border-[var(--border-strong)]"
                        />
                        <IconUserCheck className="h-4 w-4 text-[var(--brand-text)]" />
                        <span>Representante Legal ou Curador</span>
                      </label>
                      {editPossuiRep ? (
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          <div>
                            <FieldLabel htmlFor="drawer-rep-tipo">
                              Tipo
                            </FieldLabel>
                            <Select
                              id="drawer-rep-tipo"
                              value={editRepTipo}
                              onChange={(e) =>
                                setEditRepTipo(
                                  e.target.value as RepresentanteTipo
                                )
                              }
                              className="mt-1 text-xs"
                            >
                              {REPRESENTANTE_TIPOS.map((rt) => (
                                <option key={rt.value} value={rt.value}>
                                  {rt.label}
                                </option>
                              ))}
                            </Select>
                          </div>
                          <div>
                            <FieldLabel htmlFor="drawer-rep-vinculo">
                              Vínculo / Parentesco
                            </FieldLabel>
                            <Input
                              id="drawer-rep-vinculo"
                              value={editRepVinculo}
                              onChange={(e) =>
                                setEditRepVinculo(e.target.value)
                              }
                              placeholder="Ex: Mãe, Pai, Filho"
                              className="mt-1 text-xs"
                            />
                          </div>
                          <div>
                            <FieldLabel htmlFor="drawer-rep-nome">
                              Nome completo *
                            </FieldLabel>
                            <Input
                              id="drawer-rep-nome"
                              required={editPossuiRep}
                              value={editRepNome}
                              onChange={(e) =>
                                setEditRepNome(
                                  e.target.value.toLocaleUpperCase("pt-BR")
                                )
                              }
                              className="mt-1 text-xs uppercase"
                            />
                          </div>
                          <div>
                            <FieldLabel htmlFor="drawer-rep-cpf">
                              Atualizar CPF do Representante (opcional)
                            </FieldLabel>
                            <Input
                              id="drawer-rep-cpf"
                              inputMode="numeric"
                              maxLength={14}
                              value={editRepCpf}
                              onChange={(e) =>
                                setEditRepCpf(formatCpfInput(e.target.value))
                              }
                              placeholder={
                                cliente.representante_cpf_mascarado ??
                                "000.000.000-00"
                              }
                              className="mt-1 font-mono text-xs"
                            />
                          </div>
                        </div>
                      ) : null}
                    </div>

                    <div className="sm:col-span-2 space-y-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)]/35 p-3">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                        <IconKey className="h-3.5 w-3.5 text-[var(--brand-text)]" />
                        <span>Situação do Acesso Meu INSS / Gov.br</span>
                      </p>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <div>
                          <FieldLabel htmlFor="drawer-gov-sit">
                            Situação
                          </FieldLabel>
                          <Select
                            id="drawer-gov-sit"
                            value={editGovSituacao}
                            onChange={(e) =>
                              setEditGovSituacao(
                                e.target.value as GovBrSituacao
                              )
                            }
                            className="mt-1 text-xs"
                          >
                            {GOVBR_SITUACOES.map((sit) => (
                              <option key={sit.value} value={sit.value}>
                                {sit.label}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div>
                          <FieldLabel htmlFor="drawer-gov-obs">
                            Observação (não digite senhas aqui)
                          </FieldLabel>
                          <Input
                            id="drawer-gov-obs"
                            value={editGovObs}
                            onChange={(e) => setEditGovObs(e.target.value)}
                            placeholder="Ex: SMS no celular de familiar"
                            className="mt-1 text-xs"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="sm:col-span-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)]/35 p-3">
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        Assinaturas (Contrato e Procuração)
                      </p>
                      <div className="mt-2 flex flex-wrap gap-5 text-xs text-[var(--text-secondary)]">
                        <label className="inline-flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={editContratoAssinado}
                            onChange={(e) =>
                              setEditContratoAssinado(e.target.checked)
                            }
                            className="h-4 w-4 rounded border-[var(--border-strong)]"
                          />
                          <span>Contrato assinado</span>
                        </label>
                        <label className="inline-flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={editProcuracaoAssinada}
                            onChange={(e) =>
                              setEditProcuracaoAssinada(e.target.checked)
                            }
                            className="h-4 w-4 rounded border-[var(--border-strong)]"
                          />
                          <span>Procuração assinada</span>
                        </label>
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <FieldLabel>
                        Benefícios avaliados (clique para marcar/desmarcar)
                      </FieldLabel>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {BENEFICIOS_CONCRETOS.map((b) => {
                          const checked = editBeneficiosAvaliados.includes(
                            b.value
                          );
                          return (
                            <button
                              key={b.value}
                              type="button"
                              onClick={() =>
                                setEditBeneficiosAvaliados((prev) =>
                                  checked
                                    ? prev.filter((item) => item !== b.value)
                                    : [...prev, b.value]
                                )
                              }
                              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                                checked
                                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                                  : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                              }`}
                            >
                              {checked ? "✓ " : ""}
                              {b.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <FieldLabel htmlFor="drawer-edit-tel">
                        Telefone principal
                      </FieldLabel>
                      <Input
                        id="drawer-edit-tel"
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
                      <FieldLabel htmlFor="drawer-edit-tel-tipo">
                        Titularidade do telefone
                      </FieldLabel>
                      <Select
                        id="drawer-edit-tel-tipo"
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
                      <FieldLabel htmlFor="drawer-edit-email">E-mail</FieldLabel>
                      <Input
                        id="drawer-edit-email"
                        type="email"
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        className="mt-1"
                      />
                    </div>
                  </div>

                  {/* CadUnico */}
                  <div className="space-y-2.5 rounded-lg border border-[var(--border-subtle)] p-3">
                    <div>
                      <FieldLabel htmlFor="drawer-edit-cad-data">
                        Ultima atualizacao do Cadastro Unico (CadUnico)
                      </FieldLabel>
                      <Input
                        id="drawer-edit-cad-data"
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
                      <FieldLabel htmlFor="drawer-edit-ind-modo">
                        Tipo de indicador
                      </FieldLabel>
                      <Select
                        id="drawer-edit-ind-modo"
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
                        <FieldLabel htmlFor="drawer-edit-ind-id">
                          Indicador cadastrado
                        </FieldLabel>
                        <Select
                          id="drawer-edit-ind-id"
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
                        <FieldLabel htmlFor="drawer-edit-ind-av">
                          Nome do indicador avulso
                        </FieldLabel>
                        <Input
                          id="drawer-edit-ind-av"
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
                      <FieldLabel htmlFor="drawer-edit-cid-p">
                        CID-10 Principal
                      </FieldLabel>
                      <Input
                        id="drawer-edit-cid-p"
                        value={editCidPrincipal}
                        onChange={(e) =>
                          setEditCidPrincipal(e.target.value.toUpperCase())
                        }
                        placeholder="Ex: M54.5"
                        className="mt-1 font-mono uppercase"
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="drawer-edit-cid-s">
                        CIDs Secundarios (virgula)
                      </FieldLabel>
                      <Input
                        id="drawer-edit-cid-s"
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
                    <FieldLabel htmlFor="drawer-edit-obs">
                      Observações gerais
                    </FieldLabel>
                    <textarea
                      id="drawer-edit-obs"
                      rows={3}
                      value={editObs}
                      onChange={(e) => setEditObs(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-ring)]"
                    />
                  </div>

                  <div className="flex justify-end">
                    <Button type="submit" disabled={savingFicha}>
                      {savingFicha ? "Salvando..." : "Salvar alterações"}
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {previewDoc ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Visualizar ${previewDoc.nome_original}`}
          className="fixed inset-0 z-[55] flex items-center justify-center bg-slate-950/75 p-4"
        >
          <div className="h-[88vh] w-full max-w-4xl overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-card)] shadow-2xl">
            <DocumentSplitViewer
              documento={previewDoc}
              onClose={() => setPreviewDoc(null)}
              onError={(msg) => setDrawerFeedback({ tone: "error", text: msg })}
            />
          </div>
        </div>
      ) : null}

      <FloatingToast
        toast={drawerFeedback}
        onDismiss={() => setDrawerFeedback(null)}
      />
    </div>
  );
}
