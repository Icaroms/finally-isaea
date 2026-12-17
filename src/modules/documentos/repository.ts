import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AllowedDocumentMimeType,
  StorageProviderName,
} from "@/infra/storage";
import type { CategoriaDocumento } from "@/modules/documentos/schemas";

export interface DocumentoOperacionalDTO {
  id: string;
  cliente_id: string;
  caso_id: string | null;
  atualizacao_id: string | null;
  provedor: StorageProviderName;
  bucket_nome: string;
  chave_arquivo: string;
  nome_original: string;
  categoria_documento: CategoriaDocumento;
  mime_type: AllowedDocumentMimeType;
  tamanho_bytes: number;
  sha256_hash: string;
  status_upload: "pendente" | "disponivel" | "quarentena" | "excluido";
  enviado_por: string;
  enviado_por_nome: string;
  criado_em: string;
  atualizado_em: string;
  ia_analise_json?: Record<string, unknown> | null;
  ia_analisado_em?: string | null;
}

export interface DocumentoRow {
  id: string;
  cliente_id: string;
  caso_id: string | null;
  atualizacao_id: string | null;
  provedor: StorageProviderName;
  bucket_nome: string;
  chave_arquivo: string;
  nome_original: string;
  categoria_documento: CategoriaDocumento;
  mime_type: AllowedDocumentMimeType;
  tamanho_bytes: number;
  sha256_hash: string;
  status_upload: "pendente" | "disponivel" | "quarentena" | "excluido";
  enviado_por: string;
  criado_em: string;
  atualizado_em: string;
  ia_analise_json?: Record<string, unknown> | null;
  ia_analisado_em?: string | null;
}

export async function listDocumentosOperacionaisRpc(
  supabase: SupabaseClient,
  clienteId: string,
  casoId: string | null,
  categoria?: CategoriaDocumento,
  limit = 100,
  offset = 0
): Promise<{ data: DocumentoOperacionalDTO[]; error: string | null }> {
  const { data, error } = await supabase.rpc(
    "listar_documentos_operacionais",
    {
      p_cliente_id: clienteId,
      p_caso_id: casoId,
      p_categoria: categoria ?? null,
      p_limit: limit,
      p_offset: offset,
    }
  );

  return {
    data: (data as DocumentoOperacionalDTO[] | null) ?? [],
    error: error?.message ?? null,
  };
}

export async function findDocumentoById(
  supabase: SupabaseClient,
  documentoId: string
): Promise<{ data: DocumentoRow | null; error: string | null }> {
  const { data, error } = await supabase
    .from("anexos_documentos")
    .select(
      "id, cliente_id, caso_id, atualizacao_id, provedor, bucket_nome, chave_arquivo, nome_original, categoria_documento, mime_type, tamanho_bytes, sha256_hash, status_upload, enviado_por, criado_em, atualizado_em, ia_analise_json, ia_analisado_em"
    )
    .eq("id", documentoId)
    .is("excluido_em", null)
    .maybeSingle();

  return {
    data: (data as DocumentoRow | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function insertDocumentoPendente(
  supabase: SupabaseClient,
  payload: {
    cliente_id: string;
    caso_id: string | null;
    atualizacao_id: string | null;
    provedor: StorageProviderName;
    bucket_nome: string;
    chave_arquivo: string;
    nome_original: string;
    categoria_documento: CategoriaDocumento;
    mime_type: AllowedDocumentMimeType;
    tamanho_bytes: number;
    sha256_hash: string;
    enviado_por: string;
    criado_por: string;
  }
): Promise<{ data: DocumentoRow | null; error: string | null }> {
  const { data, error } = await supabase
    .from("anexos_documentos")
    .insert({
      ...payload,
      status_upload: "pendente",
    })
    .select(
      "id, cliente_id, caso_id, atualizacao_id, provedor, bucket_nome, chave_arquivo, nome_original, categoria_documento, mime_type, tamanho_bytes, sha256_hash, status_upload, enviado_por, criado_em, atualizado_em, ia_analise_json, ia_analisado_em"
    )
    .single();

  return {
    data: (data as DocumentoRow | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function confirmarUploadDocumentoRpc(
  supabase: SupabaseClient,
  documentoId: string
): Promise<{ error: string | null; code?: string }> {
  const { error } = await supabase.rpc("confirmar_upload_documento", {
    p_documento_id: documentoId,
  });

  return {
    error: error?.message ?? null,
    code: error?.code,
  };
}

export async function quarentenarUploadDocumentoRpc(
  supabase: SupabaseClient,
  documentoId: string,
  motivo: string
): Promise<{ error: string | null; code?: string }> {
  const { error } = await supabase.rpc("quarentenar_upload_documento", {
    p_documento_id: documentoId,
    p_motivo: motivo,
  });

  return {
    error: error?.message ?? null,
    code: error?.code,
  };
}

export async function softDeleteDocumentoRpc(
  supabase: SupabaseClient,
  documentoId: string,
  motivo: string
): Promise<{ error: string | null; code?: string }> {
  const { error } = await supabase.rpc("soft_delete_documento", {
    p_documento_id: documentoId,
    p_motivo: motivo,
  });

  return {
    error: error?.message ?? null,
    code: error?.code,
  };
}

export async function salvarAnaliseIaDocumentoRpc(
  supabase: SupabaseClient,
  documentoId: string,
  analise: Record<string, unknown>
): Promise<{ error: string | null }> {
  const { error } = await supabase.rpc("salvar_analise_ia_documento", {
    p_documento_id: documentoId,
    p_analise: analise,
  });

  return {
    error: error?.message ?? null,
  };
}
