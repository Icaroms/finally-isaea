import type { SupabaseClient } from "@supabase/supabase-js";
import { getStorageEnv } from "@/infra/env";
import {
  createStorageService,
  mimeTypeToExtension,
  type SignedUploadDescriptor,
} from "@/infra/storage";
import { findCasoById } from "@/modules/casos/repository";
import { findChatById } from "@/modules/chat/repository";
import { findClienteAtivoById } from "@/modules/clientes/repository";
import type { SoftDeleteMotivoInput } from "@/modules/clientes/schemas";
import {
  confirmarUploadDocumentoRpc,
  findDocumentoById,
  insertDocumentoPendente,
  listDocumentosOperacionaisRpc,
  quarentenarUploadDocumentoRpc,
  softDeleteDocumentoRpc,
  type DocumentoOperacionalDTO,
} from "@/modules/documentos/repository";
import {
  sanitizeFilename,
  type DocumentAccessInput,
  type ListDocumentosQuery,
  type UploadInitInput,
} from "@/modules/documentos/schemas";
import { recordDomainAudit, tryRecordDomainAudit } from "@/shared/audit";
import type { RequestMeta } from "@/shared/http";
import { checkRateLimit } from "@/shared/rate-limit";
import {
  AppServiceError,
  requireActiveColaborador,
} from "@/shared/service-error";

const SIGNED_READ_TTL_SECONDS = 60;

export async function listDocumentosByCaso(
  supabase: SupabaseClient,
  casoId: string,
  query: ListDocumentosQuery,
  meta: RequestMeta
): Promise<DocumentoOperacionalDTO[]> {
  await requireActiveColaborador(supabase, meta);

  const { data: caso, error: casoError } = await findCasoById(supabase, casoId);
  if (casoError || !caso) {
    throw new AppServiceError(
      404,
      "CASO_NOT_FOUND",
      "Caso previdenciario nao encontrado.",
      meta.requestId
    );
  }

  const { data, error } = await listDocumentosOperacionaisRpc(
    supabase,
    caso.cliente_id,
    caso.id,
    query.categoria,
    query.limit,
    query.offset
  );

  if (error) {
    throw new AppServiceError(
      500,
      "DOCUMENTOS_LIST_FAILED",
      "Falha ao listar documentos do caso.",
      meta.requestId
    );
  }

  return data;
}

export async function initDocumentUpload(
  supabase: SupabaseClient,
  input: UploadInitInput,
  meta: RequestMeta
): Promise<{
  documento: DocumentoOperacionalDTO;
  upload: SignedUploadDescriptor;
}> {
  const actor = await requireActiveColaborador(supabase, meta);

  const rate = checkRateLimit(`doc_upload_init:${actor.id}`, 30, 60_000);
  if (!rate.allowed) {
    throw new AppServiceError(
      429,
      "RATE_LIMITED",
      `Muitas solicitacoes de upload. Aguarde ${rate.retryAfterSeconds}s.`,
      meta.requestId
    );
  }

  let resolvedClienteId: string | null = input.cliente_id ?? null;
  const resolvedCasoId: string | null = input.caso_id ?? null;

  if (resolvedCasoId) {
    const { data: caso, error: casoError } = await findCasoById(
      supabase,
      resolvedCasoId
    );
    if (casoError || !caso) {
      throw new AppServiceError(
        404,
        "CASO_NOT_FOUND",
        "Caso previdenciario nao encontrado.",
        meta.requestId
      );
    }

    if (resolvedClienteId && resolvedClienteId !== caso.cliente_id) {
      throw new AppServiceError(
        400,
        "CLIENTE_CASO_MISMATCH",
        "cliente_id informado diverge do caso selecionado.",
        meta.requestId
      );
    }

    resolvedClienteId = caso.cliente_id;
  } else if (resolvedClienteId) {
    const { data: cliente, error: clienteError } = await findClienteAtivoById(
      supabase,
      resolvedClienteId
    );
    if (clienteError || !cliente) {
      throw new AppServiceError(
        404,
        "CLIENTE_NOT_FOUND",
        "Cliente informado nao encontrado.",
        meta.requestId
      );
    }
  }

  if (!resolvedClienteId) {
    throw new AppServiceError(
      400,
      "MISSING_CLIENTE",
      "Cliente nao identificado para o anexo.",
      meta.requestId
    );
  }

  if (input.atualizacao_id) {
    const { data: chat, error: chatError } = await findChatById(
      supabase,
      input.atualizacao_id
    );
    if (
      chatError ||
      !chat ||
      chat.cliente_id !== resolvedClienteId ||
      (chat.caso_id !== null && chat.caso_id !== resolvedCasoId)
    ) {
      throw new AppServiceError(
        400,
        "INVALID_ATUALIZACAO",
        "Atualizacao da timeline invalida para este cliente ou caso.",
        meta.requestId
      );
    }
  }

  const storageEnv = getStorageEnv();
  const ext = mimeTypeToExtension(input.mime_type);
  const chaveArquivo = `clientes/${resolvedClienteId}/${crypto.randomUUID()}.${ext}`;

  const { data: created, error: insertError } = await insertDocumentoPendente(
    supabase,
    {
      cliente_id: resolvedClienteId,
      caso_id: resolvedCasoId,
      atualizacao_id: input.atualizacao_id ?? null,
      provedor: storageEnv.provider,
      bucket_nome: storageEnv.bucketDocumentos,
      chave_arquivo: chaveArquivo,
      nome_original: input.nome_original,
      categoria_documento: input.categoria_documento,
      mime_type: input.mime_type,
      tamanho_bytes: input.tamanho_bytes,
      sha256_hash: input.sha256_hash,
      enviado_por: actor.id,
      criado_por: actor.id,
    }
  );

  if (insertError || !created) {
    throw new AppServiceError(
      400,
      "DOCUMENTO_INIT_FAILED",
      "Nao foi possivel iniciar o registro do documento.",
      meta.requestId
    );
  }

  const storage = createStorageService(supabase, created.provedor);

  let upload: SignedUploadDescriptor;
  try {
    upload = await storage.createSignedUpload({
      bucket: created.bucket_nome,
      key: created.chave_arquivo,
      mimeType: created.mime_type,
    });
  } catch {
    await quarentenarUploadDocumentoRpc(
      supabase,
      created.id,
      "falha_ao_gerar_url_assinada_upload"
    );

    throw new AppServiceError(
      502,
      "STORAGE_UPLOAD_SIGN_FAILED",
      "Nao foi possivel gerar permissao segura de envio no Storage.",
      meta.requestId
    );
  }

  await recordDomainAudit(supabase, {
    acao: "iniciar_upload_documento",
    entidade: "anexos_documentos",
    entidadeId: created.id,
    clienteId: created.cliente_id,
    casoId: created.caso_id,
    sucesso: true,
    detalhes: {
      categoria: created.categoria_documento,
      mime_type: created.mime_type,
      tamanho_bytes: created.tamanho_bytes,
    },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return {
    documento: {
      ...created,
      enviado_por_nome: actor.nome_completo,
    },
    upload,
  };
}

export async function confirmDocumentUpload(
  supabase: SupabaseClient,
  documentoId: string,
  meta: RequestMeta
): Promise<DocumentoOperacionalDTO> {
  const actor = await requireActiveColaborador(supabase, meta);

  const { data: doc, error: findError } = await findDocumentoById(
    supabase,
    documentoId
  );

  if (findError || !doc) {
    throw new AppServiceError(
      404,
      "DOCUMENTO_NOT_FOUND",
      "Documento nao encontrado.",
      meta.requestId
    );
  }

  if (doc.enviado_por !== actor.id && actor.papel !== "admin") {
    await tryRecordDomainAudit(supabase, {
      acao: "confirmar_upload_documento",
      entidade: "anexos_documentos",
      entidadeId: doc.id,
      clienteId: doc.cliente_id,
      casoId: doc.caso_id,
      sucesso: false,
      detalhes: { motivo_erro: "nao_proprietario" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      403,
      "FORBIDDEN",
      "Apenas o autor do envio ou admin pode confirmar este documento.",
      meta.requestId
    );
  }

  if (doc.status_upload !== "pendente") {
    throw new AppServiceError(
      409,
      "UPLOAD_NOT_PENDING",
      "Este documento nao esta pendente de confirmacao.",
      meta.requestId
    );
  }

  const storage = createStorageService(supabase, doc.provedor);
  const verification = await storage.inspectAndVerifyObject({
    bucket: doc.bucket_nome,
    key: doc.chave_arquivo,
    expectedMimeType: doc.mime_type,
    expectedSizeBytes: doc.tamanho_bytes,
    expectedSha256: doc.sha256_hash,
  });

  if (!verification.ok) {
    let cleanupStatus = "storage_cleanup_ok";
    try {
      await storage.deleteObject({
        bucket: doc.bucket_nome,
        key: doc.chave_arquivo,
      });
    } catch {
      cleanupStatus = "storage_cleanup_falhou";
    }

    await quarentenarUploadDocumentoRpc(
      supabase,
      doc.id,
      `${verification.reason ?? "validacao_binaria_falhou"}|${cleanupStatus}`
    );

    throw new AppServiceError(
      422,
      "INVALID_UPLOAD_BINARY",
      "Arquivo rejeitado na validacao binaria/integridade (assinatura real ou hash divergentes).",
      meta.requestId
    );
  }

  const { error: confirmError, code } = await confirmarUploadDocumentoRpc(
    supabase,
    doc.id
  );

  if (confirmError) {
    await tryRecordDomainAudit(supabase, {
      acao: "confirmar_upload_documento",
      entidade: "anexos_documentos",
      entidadeId: doc.id,
      clienteId: doc.cliente_id,
      casoId: doc.caso_id,
      sucesso: false,
      detalhes: {
        motivo_erro: "falha_rpc_confirmacao",
        code: code ?? "unknown",
      },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      code === "42501" ? 403 : 400,
      "DOCUMENTO_CONFIRM_FAILED",
      "Nao foi possivel confirmar o documento no banco.",
      meta.requestId
    );
  }

  return {
    ...doc,
    status_upload: "disponivel",
    atualizado_em: new Date().toISOString(),
    enviado_por_nome: actor.nome_completo,
  };
}

export async function issueDocumentAccessUrl(
  supabase: SupabaseClient,
  documentoId: string,
  input: DocumentAccessInput,
  meta: RequestMeta
): Promise<{
  signedUrl: string;
  expiresInSeconds: number;
  mimeType: string;
  nomeOriginal: string;
}> {
  const actor = await requireActiveColaborador(supabase, meta);

  const rate = checkRateLimit(`doc_access:${actor.id}`, 60, 60_000);
  if (!rate.allowed) {
    await tryRecordDomainAudit(supabase, {
      acao: "excesso_taxa_acesso_documento",
      entidade: "anexos_documentos",
      entidadeId: documentoId,
      sucesso: false,
      detalhes: { finalidade: input.finalidade },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      429,
      "RATE_LIMITED",
      `Limite temporario de visualizacao atingido. Aguarde ${rate.retryAfterSeconds}s.`,
      meta.requestId
    );
  }

  const { data: doc, error: findError } = await findDocumentoById(
    supabase,
    documentoId
  );

  if (findError || !doc) {
    throw new AppServiceError(
      404,
      "DOCUMENTO_NOT_FOUND",
      "Documento nao encontrado ou excluido.",
      meta.requestId
    );
  }

  if (doc.status_upload !== "disponivel") {
    await tryRecordDomainAudit(supabase, {
      acao: "acesso_negado_documento",
      entidade: "anexos_documentos",
      entidadeId: doc.id,
      clienteId: doc.cliente_id,
      casoId: doc.caso_id,
      sucesso: false,
      detalhes: {
        motivo: "status_upload_indisponivel",
        status_upload: doc.status_upload,
        finalidade: input.finalidade,
      },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      409,
      "DOCUMENTO_UNAVAILABLE",
      "Documento ainda nao disponivel para visualizacao.",
      meta.requestId
    );
  }

  const { data: cliente } = await findClienteAtivoById(
    supabase,
    doc.cliente_id
  );
  if (!cliente) {
    await tryRecordDomainAudit(supabase, {
      acao: "acesso_negado_documento",
      entidade: "anexos_documentos",
      entidadeId: doc.id,
      clienteId: doc.cliente_id,
      casoId: doc.caso_id,
      sucesso: false,
      detalhes: { motivo: "cliente_inativo_ou_excluido" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      404,
      "CLIENTE_NOT_FOUND",
      "Cliente associado nao encontrado.",
      meta.requestId
    );
  }

  if (doc.caso_id) {
    const { data: caso } = await findCasoById(supabase, doc.caso_id);
    if (!caso) {
      await tryRecordDomainAudit(supabase, {
        acao: "acesso_negado_documento",
        entidade: "anexos_documentos",
        entidadeId: doc.id,
        clienteId: doc.cliente_id,
        casoId: doc.caso_id,
        sucesso: false,
        detalhes: { motivo: "caso_excluido" },
        enderecoIp: meta.enderecoIp,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });

      throw new AppServiceError(
        404,
        "CASO_NOT_FOUND",
        "Caso associado nao encontrado.",
        meta.requestId
      );
    }
  }

  const storage = createStorageService(supabase, doc.provedor);
  const safeName = sanitizeFilename(doc.nome_original) || "documento";

  let signedUrl: string;
  try {
    signedUrl = await storage.createSignedReadUrl({
      bucket: doc.bucket_nome,
      key: doc.chave_arquivo,
      expiresInSeconds: SIGNED_READ_TTL_SECONDS,
      downloadFilename: input.finalidade === "download" ? safeName : undefined,
    });
  } catch {
    await tryRecordDomainAudit(supabase, {
      acao: "acesso_negado_documento",
      entidade: "anexos_documentos",
      entidadeId: doc.id,
      clienteId: doc.cliente_id,
      casoId: doc.caso_id,
      sucesso: false,
      detalhes: { motivo: "falha_assinatura_storage", finalidade: input.finalidade },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      502,
      "STORAGE_SIGN_READ_FAILED",
      "Nao foi possivel emitir link temporario de leitura.",
      meta.requestId
    );
  }

  const acaoAudit =
    input.finalidade === "download"
      ? "download_documento"
      : input.finalidade === "renovacao_leitura"
        ? "renovar_leitura_documento"
        : "visualizar_documento";

  await recordDomainAudit(supabase, {
    acao: acaoAudit,
    entidade: "anexos_documentos",
    entidadeId: doc.id,
    clienteId: doc.cliente_id,
    casoId: doc.caso_id,
    sucesso: true,
    detalhes: {
      finalidade: input.finalidade,
      categoria: doc.categoria_documento,
      mime_type: doc.mime_type,
      tamanho_bytes: doc.tamanho_bytes,
    },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return {
    signedUrl,
    expiresInSeconds: SIGNED_READ_TTL_SECONDS,
    mimeType: doc.mime_type,
    nomeOriginal: safeName,
  };
}

export async function softDeleteDocumento(
  supabase: SupabaseClient,
  documentoId: string,
  input: SoftDeleteMotivoInput,
  meta: RequestMeta
): Promise<{ ok: true }> {
  const actor = await requireActiveColaborador(supabase, meta);

  if (actor.papel !== "admin" && actor.papel !== "advogado") {
    await tryRecordDomainAudit(supabase, {
      acao: "soft_delete_documento",
      entidade: "anexos_documentos",
      entidadeId: documentoId,
      sucesso: false,
      detalhes: { motivo_erro: "papel_sem_permissao" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      403,
      "FORBIDDEN",
      "Apenas admin ou advogado podem excluir documentos.",
      meta.requestId
    );
  }

  const { error, code } = await softDeleteDocumentoRpc(
    supabase,
    documentoId,
    input.motivo
  );

  if (error) {
    const isNotFound = code === "P0002";

    await tryRecordDomainAudit(supabase, {
      acao: "soft_delete_documento",
      entidade: "anexos_documentos",
      entidadeId: documentoId,
      sucesso: false,
      detalhes: { motivo_erro: isNotFound ? "nao_encontrado" : "erro_rpc" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      code === "42501" ? 403 : isNotFound ? 404 : 400,
      isNotFound ? "NOT_FOUND" : "DOCUMENTO_DELETE_FAILED",
      isNotFound
        ? "Documento nao encontrado ou ja excluido."
        : "Nao foi possivel excluir o documento.",
      meta.requestId
    );
  }

  return { ok: true };
}
