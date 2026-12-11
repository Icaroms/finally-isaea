"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  DocumentSplitViewer,
  type DocumentoViewerItem,
} from "@/modules/documentos/components/DocumentSplitViewer";
import { getSaoPauloDateIso } from "@/shared/dates";
import { fetchJsonSafe } from "@/shared/fetch-json";

type DrawerTab = "prazos" | "chat" | "documentos";

export interface CasoDrawerHeader {
  id: string;
  cliente_id: string;
  cliente_nome: string;
  cliente_cpf_mascarado: string;
  titulo: string;
  especie_beneficio: string;
  esfera: string;
  numero_beneficio: string | null;
  der: string | null;
  prazo_fatal: string | null;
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

interface ChatItem {
  id: string;
  mensagem: string;
  tipo_evento: string;
  fixada: boolean;
  criado_em: string;
  autor_nome: string;
  autor_papel: string;
}

interface DocumentoItem extends DocumentoViewerItem {
  caso_id: string | null;
  status_upload: string;
}

interface ApiErrorPayload {
  error?: string;
  request_id?: string;
}

const TIPOS_PRAZO = [
  { value: "exigencia_inss", label: "Exigencia INSS" },
  { value: "pericia_medica", label: "Pericia Medica" },
  { value: "avaliacao_social", label: "Avaliacao Social" },
  { value: "audiencia", label: "Audiencia" },
  { value: "prazo_recursal", label: "Prazo Recursal" },
  { value: "outro", label: "Outro" },
];

const TIPOS_CHAT = [
  { value: "nota_interna", label: "Nota interna" },
  { value: "andamento_inss", label: "Andamento INSS" },
  { value: "andamento_judicial", label: "Andamento Judicial" },
  { value: "atendimento_cliente", label: "Atendimento ao cliente" },
  { value: "exigencia", label: "Exigencia" },
  { value: "documento", label: "Registro documental" },
];

const CATEGORIAS_DOC = [
  { value: "cnis", label: "CNIS" },
  { value: "laudo_medico", label: "Laudo Medico" },
  { value: "carta_exigencia", label: "Carta de Exigencia" },
  { value: "procuracao", label: "Procuracao / Contrato" },
  { value: "identificacao", label: "Documento de Identificacao" },
  { value: "comprovante_residencia", label: "Comprovante de Residencia" },
  { value: "ctps_ppp", label: "CTPS / PPP" },
  { value: "processo_administrativo", label: "Processo Administrativo (PA)" },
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

function formatErr(fallback: string, data: ApiErrorPayload | null): string {
  const base = data?.error ?? fallback;
  return data?.request_id ? `${base} (Protocolo: ${data.request_id})` : base;
}

async function computeSha256Hex(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function loadDrawerBundle(
  casoId: string,
  categoriaFilter: string
): Promise<{
  ok: boolean;
  error?: string;
  prazos: PrazoItem[];
  mensagens: ChatItem[];
  documentos: DocumentoItem[];
}> {
  const docQuery = categoriaFilter
    ? `?categoria=${encodeURIComponent(categoriaFilter)}`
    : "";

  const [prazosRes, chatRes, docsRes] = await Promise.all([
    fetchJsonSafe<ApiErrorPayload & { prazos?: PrazoItem[] }>(
      `/api/casos/${casoId}/prazos`,
      { cache: "no-store" }
    ),
    fetchJsonSafe<ApiErrorPayload & { mensagens?: ChatItem[] }>(
      `/api/casos/${casoId}/chat`,
      { cache: "no-store" }
    ),
    fetchJsonSafe<ApiErrorPayload & { documentos?: DocumentoItem[] }>(
      `/api/casos/${casoId}/documentos${docQuery}`,
      { cache: "no-store" }
    ),
  ]);

  if (!prazosRes.ok) {
    return {
      ok: false,
      error: formatErr("Erro ao listar prazos.", prazosRes.data),
      prazos: [],
      mensagens: [],
      documentos: [],
    };
  }
  if (!chatRes.ok) {
    return {
      ok: false,
      error: formatErr("Erro ao listar timeline interna.", chatRes.data),
      prazos: prazosRes.data?.prazos ?? [],
      mensagens: [],
      documentos: [],
    };
  }
  if (!docsRes.ok) {
    return {
      ok: false,
      error: formatErr("Erro ao listar documentos.", docsRes.data),
      prazos: prazosRes.data?.prazos ?? [],
      mensagens: chatRes.data?.mensagens ?? [],
      documentos: [],
    };
  }

  return {
    ok: true,
    prazos: prazosRes.data?.prazos ?? [],
    mensagens: chatRes.data?.mensagens ?? [],
    documentos: docsRes.data?.documentos ?? [],
  };
}

export function CaseWorkspaceDrawer({
  caso,
  actorPapel,
  onClose,
  onReloadCasos,
  onFeedback,
}: {
  caso: CasoDrawerHeader;
  actorPapel: string | null;
  onClose: () => void;
  onReloadCasos: () => Promise<void>;
  onFeedback: (msg: string | null) => void;
}) {
  const [tab, setTab] = useState<DrawerTab>("prazos");
  const [loading, setLoading] = useState(true);
  const [drawerError, setDrawerError] = useState<string | null>(null);

  const [prazos, setPrazos] = useState<PrazoItem[]>([]);
  const [mensagens, setMensagens] = useState<ChatItem[]>([]);
  const [documentos, setDocumentos] = useState<DocumentoItem[]>([]);

  const [prazoTipo, setPrazoTipo] = useState("exigencia_inss");
  const [prazoTitulo, setPrazoTitulo] = useState("");
  const [prazoData, setPrazoData] = useState("");
  const [savingPrazo, setSavingPrazo] = useState(false);

  const [chatMensagem, setChatMensagem] = useState("");
  const [chatTipo, setChatTipo] = useState("nota_interna");
  const [chatFixada, setChatFixada] = useState(false);
  const [savingChat, setSavingChat] = useState(false);

  const [docCategoriaFilter, setDocCategoriaFilter] = useState("");
  const [uploadCategoria, setUploadCategoria] = useState("cnis");
  const [uploadEscopo, setUploadEscopo] = useState<"caso" | "cliente">("caso");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [uploadingStage, setUploadingStage] = useState<string | null>(null);

  const [viewerDoc, setViewerDoc] = useState<DocumentoViewerItem | null>(null);

  const canPin =
    actorPapel === "admin" ||
    actorPapel === "advogado" ||
    actorPapel === "analista";
  const canDelete = actorPapel === "admin" || actorPapel === "advogado";

  const refreshBundle = useCallback(async () => {
    setLoading(true);
    const result = await loadDrawerBundle(caso.id, docCategoriaFilter);
    if (!result.ok) {
      setDrawerError(result.error ?? "Falha ao carregar painel do caso.");
    } else {
      setDrawerError(null);
      setPrazos(result.prazos);
      setMensagens(result.mensagens);
      setDocumentos(result.documentos);
    }
    setLoading(false);
  }, [caso.id, docCategoriaFilter]);

  useEffect(() => {
    let active = true;
    void loadDrawerBundle(caso.id, docCategoriaFilter).then((result) => {
      if (!active) return;
      if (!result.ok) {
        setDrawerError(result.error ?? "Falha ao carregar painel do caso.");
      } else {
        setDrawerError(null);
        setPrazos(result.prazos);
        setMensagens(result.mensagens);
        setDocumentos(result.documentos);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [caso.id, docCategoriaFilter]);

  async function handleCreatePrazo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingPrazo(true);
    setDrawerError(null);

    const res = await fetchJsonSafe<ApiErrorPayload>(
      `/api/casos/${caso.id}/prazos`,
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
      setDrawerError(formatErr("Falha ao registrar prazo.", res.data));
      return;
    }

    setPrazoTitulo("");
    setPrazoData("");
    await refreshBundle();
    await onReloadCasos();
  }

  async function handleUpdatePrazoStatus(
    prazoId: string,
    status: "concluido" | "cancelado"
  ) {
    const res = await fetchJsonSafe<ApiErrorPayload>(`/api/prazos/${prazoId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });

    if (!res.ok) {
      setDrawerError(formatErr("Falha ao atualizar prazo.", res.data));
      return;
    }

    await refreshBundle();
    await onReloadCasos();
  }

  async function handleCreateChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingChat(true);
    setDrawerError(null);

    const res = await fetchJsonSafe<ApiErrorPayload>(
      `/api/casos/${caso.id}/chat`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mensagem: chatMensagem,
          tipo_evento: chatTipo,
          fixada: canPin ? chatFixada : false,
        }),
      }
    );

    setSavingChat(false);
    if (!res.ok) {
      setDrawerError(formatErr("Falha ao publicar nota interna.", res.data));
      return;
    }

    setChatMensagem("");
    setChatFixada(false);
    await refreshBundle();
  }

  async function handleTogglePin(chatId: string, currentFixada: boolean) {
    const res = await fetchJsonSafe<ApiErrorPayload>(`/api/chat/${chatId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fixada: !currentFixada }),
    });

    if (!res.ok) {
      setDrawerError(formatErr("Falha ao alterar fixacao.", res.data));
      return;
    }

    await refreshBundle();
  }

  async function handleSoftDeleteChat(chatId: string) {
    const motivo = window.prompt("Motivo da exclusao logica da mensagem:");
    if (!motivo || motivo.trim().length < 3) return;

    const res = await fetchJsonSafe<ApiErrorPayload>(
      `/api/chat/${chatId}/excluir`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ motivo: motivo.trim() }),
      }
    );

    if (!res.ok) {
      setDrawerError(formatErr("Falha ao excluir mensagem.", res.data));
      return;
    }

    await refreshBundle();
  }

  async function handleUploadDocumento(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFile) {
      setDrawerError("Selecione um arquivo PDF, JPG ou PNG.");
      return;
    }

    if (
      !["application/pdf", "image/jpeg", "image/png"].includes(
        selectedFile.type
      )
    ) {
      setDrawerError("Formato nao permitido. Envie PDF, JPG ou PNG.");
      return;
    }

    if (selectedFile.size <= 0 || selectedFile.size > 52_428_800) {
      setDrawerError("O arquivo deve ter entre 1 byte e 50 MB.");
      return;
    }

    setDrawerError(null);
    setUploadingStage("Calculando SHA-256...");

    let sha256: string;
    try {
      sha256 = await computeSha256Hex(selectedFile);
    } catch {
      setUploadingStage(null);
      setDrawerError("Falha ao calcular hash SHA-256 no navegador.");
      return;
    }

    setUploadingStage("Autorizando envio seguro...");
    const initRes = await fetchJsonSafe<
      ApiErrorPayload & {
        documento?: { id: string };
        upload?: {
          signedUrl: string;
          method: "PUT";
          uploadMode: "supabase-multipart" | "raw-put";
          headers: Record<string, string>;
        };
      }
    >("/api/documentos/upload-init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        caso_id: uploadEscopo === "caso" ? caso.id : null,
        cliente_id: caso.cliente_id,
        nome_original: selectedFile.name,
        categoria_documento: uploadCategoria,
        mime_type: selectedFile.type,
        tamanho_bytes: selectedFile.size,
        sha256_hash: sha256,
      }),
    });

    if (!initRes.ok || !initRes.data?.documento || !initRes.data?.upload) {
      setUploadingStage(null);
      setDrawerError(formatErr("Falha ao iniciar upload seguro.", initRes.data));
      return;
    }

    setUploadingStage("Enviando direto para o Storage privado...");
    try {
      const { signedUrl, method, uploadMode, headers } = initRes.data.upload;
      let uploadBody: BodyInit;

      if (uploadMode === "supabase-multipart") {
        const formData = new FormData();
        formData.append("cacheControl", "3600");
        formData.append("", selectedFile);
        uploadBody = formData;
      } else {
        uploadBody = selectedFile;
      }

      const putResponse = await fetch(signedUrl, {
        method,
        headers,
        body: uploadBody,
      });

      if (!putResponse.ok) {
        setUploadingStage(null);
        setDrawerError("Falha ao enviar arquivo ao Object Storage.");
        return;
      }
    } catch {
      setUploadingStage(null);
      setDrawerError("Erro de rede no envio direto ao Object Storage.");
      return;
    }

    setUploadingStage("Validando magic bytes e integridade...");
    const confirmRes = await fetchJsonSafe<ApiErrorPayload>(
      `/api/documentos/${initRes.data.documento.id}/confirm`,
      {
        method: "POST",
      }
    );

    setUploadingStage(null);
    if (!confirmRes.ok) {
      setDrawerError(
        formatErr("Arquivo rejeitado na verificacao de seguranca.", confirmRes.data)
      );
      return;
    }

    setSelectedFile(null);
    setFileInputKey((k) => k + 1);
    onFeedback(`Documento "${selectedFile.name}" anexado com verificacao SHA-256.`);
    await refreshBundle();
  }

  async function handleSoftDeleteDoc(docId: string) {
    const motivo = window.prompt("Motivo da exclusao logica do documento:");
    if (!motivo || motivo.trim().length < 3) return;

    const res = await fetchJsonSafe<ApiErrorPayload>(
      `/api/documentos/${docId}/excluir`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ motivo: motivo.trim() }),
      }
    );

    if (!res.ok) {
      setDrawerError(formatErr("Falha ao excluir documento.", res.data));
      return;
    }

    if (viewerDoc?.id === docId) {
      setViewerDoc(null);
    }
    await refreshBundle();
  }

  const handleViewerError = useCallback((msg: string) => {
    setDrawerError(msg);
  }, []);

  return (
    <aside
      className={`fixed inset-y-0 right-0 z-30 flex w-full flex-col border-l border-slate-200 bg-white shadow-2xl transition-all ${
        viewerDoc ? "max-w-6xl" : "max-w-xl"
      }`}
    >
      <div
        className={`grid h-full flex-1 overflow-hidden ${
          viewerDoc ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1"
        }`}
      >
        {viewerDoc ? (
          <DocumentSplitViewer
            key={viewerDoc.id}
            documento={viewerDoc}
            onClose={() => setViewerDoc(null)}
            onError={handleViewerError}
          />
        ) : null}

        <div className="flex h-full flex-col overflow-hidden p-6">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Dossie do Caso • {caso.cliente_cpf_mascarado}
              </p>
              <h2 className="truncate text-base font-semibold text-slate-900">
                {caso.cliente_nome} — {caso.titulo}
              </h2>
              <p className="mt-1 text-[11px] text-slate-600">
                {caso.especie_beneficio} • {caso.esfera}
                {caso.numero_beneficio ? ` • NB ${caso.numero_beneficio}` : ""}
                {caso.der ? ` • DER ${caso.der}` : ""}
              </p>
              <div className="mt-2">
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] ${getPrazoBadgeClass(
                    caso.prazo_fatal
                  )}`}
                >
                  Prazo fatal: {caso.prazo_fatal ?? "Sem prazo"}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
            >
              Fechar
            </button>
          </div>

          <div className="mt-3 flex gap-2 border-b border-slate-200 pb-3 text-xs font-medium">
            {(
              [
                ["prazos", `Prazos (${prazos.length})`],
                ["chat", `Timeline Interna (${mensagens.length})`],
                ["documentos", `Documentos (${documentos.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`rounded-lg px-3 py-1.5 transition ${
                  tab === key
                    ? "bg-slate-900 text-white"
                    : "border border-slate-300 text-slate-700 hover:bg-slate-50"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {drawerError ? (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
              {drawerError}
            </div>
          ) : null}

          <div className="mt-4 flex-1 overflow-y-auto pr-1">
            {loading ? (
              <p className="text-xs text-slate-500">
                Carregando dados do caso...
              </p>
            ) : tab === "prazos" ? (
              <div className="space-y-4">
                <form
                  onSubmit={handleCreatePrazo}
                  className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3"
                >
                  <select
                    value={prazoTipo}
                    onChange={(e) => setPrazoTipo(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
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
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <div className="flex gap-2">
                    <input
                      type="date"
                      required
                      value={prazoData}
                      onChange={(e) => setPrazoData(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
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

                {prazos.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Nenhum prazo ou exigencia registrado neste caso.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {prazos.map((pz) => (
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
                    ))}
                  </div>
                )}
              </div>
            ) : tab === "chat" ? (
              <div className="space-y-4">
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-950">
                  Timeline interna da equipe — visivel apenas para colaboradores
                  ativos (nao enviada ao segurado).
                </p>

                <form
                  onSubmit={handleCreateChat}
                  className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <select
                      value={chatTipo}
                      onChange={(e) => setChatTipo(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {TIPOS_CHAT.map((tp) => (
                        <option key={tp.value} value={tp.value}>
                          {tp.label}
                        </option>
                      ))}
                    </select>
                    {canPin ? (
                      <label className="flex items-center gap-1.5 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={chatFixada}
                          onChange={(e) => setChatFixada(e.target.checked)}
                        />
                        Fixar no topo
                      </label>
                    ) : null}
                  </div>
                  <textarea
                    required
                    rows={3}
                    value={chatMensagem}
                    onChange={(e) => setChatMensagem(e.target.value)}
                    placeholder="Registre andamento, resumo de contato ou anotacao tecnica..."
                    className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={savingChat}
                    className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {savingChat ? "Registrando..." : "Publicar na timeline"}
                  </button>
                </form>

                {mensagens.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Nenhuma atualizacao registrada neste caso ainda.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {mensagens.map((msg) => (
                      <div
                        key={msg.id}
                        className={`rounded-lg border p-3 text-xs ${
                          msg.fixada
                            ? "border-amber-300 bg-amber-50/50"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            {msg.autor_nome}{" "}
                            <span className="font-normal text-slate-500">
                              ({msg.autor_papel})
                            </span>
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {msg.fixada ? "Fixada • " : ""}
                            {msg.tipo_evento} •{" "}
                            {new Date(msg.criado_em).toLocaleString("pt-BR")}
                          </span>
                        </div>
                        <p className="mt-2 whitespace-pre-wrap text-slate-800">
                          {msg.mensagem}
                        </p>
                        <div className="mt-2 flex gap-2">
                          {canPin ? (
                            <button
                              type="button"
                              onClick={() =>
                                void handleTogglePin(msg.id, msg.fixada)
                              }
                              className="rounded border border-slate-300 px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100"
                            >
                              {msg.fixada ? "Desafixar" : "Fixar"}
                            </button>
                          ) : null}
                          {canDelete ? (
                            <button
                              type="button"
                              onClick={() => void handleSoftDeleteChat(msg.id)}
                              className="rounded border border-red-200 px-2 py-0.5 text-[11px] text-red-700 hover:bg-red-50"
                            >
                              Excluir
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <form
                  onSubmit={handleUploadDocumento}
                  className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3"
                >
                  <p className="text-xs font-semibold text-slate-900">
                    Anexar Documento Seguro (PDF, JPG ou PNG ate 50 MB)
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <select
                      value={uploadCategoria}
                      onChange={(e) => setUploadCategoria(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {CATEGORIAS_DOC.map((cat) => (
                        <option key={cat.value} value={cat.value}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={uploadEscopo}
                      onChange={(e) =>
                        setUploadEscopo(
                          e.target.value === "cliente" ? "cliente" : "caso"
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="caso">Vincular a este caso</option>
                      <option value="cliente">Dossie geral do cliente</option>
                    </select>
                  </div>
                  <input
                    key={fileInputKey}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                    onChange={(e) =>
                      setSelectedFile(e.target.files?.[0] ?? null)
                    }
                    className="block w-full text-xs text-slate-700"
                  />
                  <button
                    type="submit"
                    disabled={Boolean(uploadingStage)}
                    className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {uploadingStage ?? "Enviar para Storage privado"}
                  </button>
                </form>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700">
                    Filtrar por categoria:
                  </span>
                  <select
                    value={docCategoriaFilter}
                    onChange={(e) => setDocCategoriaFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                  >
                    <option value="">Todas as categorias</option>
                    {CATEGORIAS_DOC.map((cat) => (
                      <option key={cat.value} value={cat.value}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>

                {documentos.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Nenhum documento disponivel nesta categoria.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {documentos.map((doc) => (
                      <div
                        key={doc.id}
                        className="rounded-lg border border-slate-200 p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">
                              {doc.nome_original}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {doc.categoria_documento} •{" "}
                              {doc.caso_id === null
                                ? "Dossie do cliente • "
                                : ""}
                              {doc.mime_type} •{" "}
                              {new Date(doc.criado_em).toLocaleDateString("pt-BR")}
                            </p>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setViewerDoc(doc)}
                            className="rounded bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
                          >
                            Abrir em Split-View
                          </button>
                          {canDelete ? (
                            <button
                              type="button"
                              onClick={() => void handleSoftDeleteDoc(doc.id)}
                              className="rounded border border-red-200 px-2.5 py-1 text-[11px] text-red-700 hover:bg-red-50"
                            >
                              Excluir
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
