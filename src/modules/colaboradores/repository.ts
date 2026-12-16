import type { SupabaseClient } from "@supabase/supabase-js";
import type { PapelColaborador } from "@/modules/colaboradores/schemas";

export interface ColaboradorRecord {
  id: string;
  auth_user_id: string;
  nome_completo: string;
  email: string;
  papel: PapelColaborador;
  status: "ativo" | "inativo";
  cargo_funcao_id?: string | null;
  oculto_historico?: boolean;
  email_confirmado?: boolean;
  convidado_em?: string | null;
  ultimo_acesso_em?: string | null;
  estado_acesso?: "ativo" | "convite_pendente" | "inativo";
  criado_em: string;
  atualizado_em: string;
  criado_por: string | null;
  desativado_em: string | null;
  desativado_por: string | null;
}

export interface ColaboradorPublicDTO {
  id: string;
  nome_completo: string;
  email: string;
  papel: PapelColaborador;
  status: "ativo" | "inativo";
  cargo_funcao_id?: string | null;
  email_confirmado?: boolean;
  convidado_em?: string | null;
  ultimo_acesso_em?: string | null;
  estado_acesso?: "ativo" | "convite_pendente" | "inativo";
  criado_em: string;
  atualizado_em: string;
  desativado_em: string | null;
}

export function toColaboradorPublicDTO(
  record: ColaboradorRecord
): ColaboradorPublicDTO {
  return {
    id: record.id,
    nome_completo: record.nome_completo,
    email: record.email,
    papel: record.papel,
    status: record.status,
    cargo_funcao_id: record.cargo_funcao_id ?? null,
    email_confirmado: record.email_confirmado,
    convidado_em: record.convidado_em ?? null,
    ultimo_acesso_em: record.ultimo_acesso_em ?? null,
    estado_acesso:
      record.estado_acesso ??
      (record.status === "inativo" ? "inativo" : "ativo"),
    criado_em: record.criado_em,
    atualizado_em: record.atualizado_em,
    desativado_em: record.desativado_em,
  };
}

export interface AuditParams {
  acao: string;
  entidade: string;
  entidadeId?: string | null;
  sucesso: boolean;
  detalhes?: Record<string, unknown>;
  enderecoIp?: string | null;
  userAgent?: string | null;
  requestId: string;
}

const COLABORADOR_COLUMNS =
  "id, auth_user_id, nome_completo, email, papel, status, cargo_funcao_id, oculto_historico, criado_em, atualizado_em, criado_por, desativado_em, desativado_por";

export async function findColaboradorByAuthUserId(
  supabase: SupabaseClient,
  authUserId: string
): Promise<{ data: ColaboradorRecord | null; error: string | null }> {
  const { data, error } = await supabase
    .from("colaboradores")
    .select(COLABORADOR_COLUMNS)
    .eq("auth_user_id", authUserId)
    .maybeSingle();

  return {
    data: (data as ColaboradorRecord | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function findColaboradorById(
  supabase: SupabaseClient,
  id: string
): Promise<{ data: ColaboradorRecord | null; error: string | null }> {
  const { data, error } = await supabase
    .from("colaboradores")
    .select(COLABORADOR_COLUMNS)
    .eq("id", id)
    .maybeSingle();

  return {
    data: (data as ColaboradorRecord | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function findColaboradorByEmail(
  supabase: SupabaseClient,
  email: string
): Promise<{ data: ColaboradorRecord | null; error: string | null }> {
  const { data, error } = await supabase
    .from("colaboradores")
    .select(COLABORADOR_COLUMNS)
    .eq("email", email.toLowerCase())
    .maybeSingle();

  return {
    data: (data as ColaboradorRecord | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function listAllColaboradores(
  supabase: SupabaseClient
): Promise<{ data: ColaboradorRecord[]; error: string | null }> {
  if (typeof supabase.rpc === "function") {
    const rpcRes = await supabase.rpc("listar_colaboradores_com_status_auth");
    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      return {
        data: rpcRes.data as ColaboradorRecord[],
        error: null,
      };
    }
  }

  const { data, error } = await supabase
    .from("colaboradores")
    .select(COLABORADOR_COLUMNS)
    .order("nome_completo", { ascending: true });

  const rows = ((data as ColaboradorRecord[] | null) ?? []).filter(
    (row) => !row.oculto_historico
  );

  return {
    data: rows,
    error: error?.message ?? null,
  };
}

export async function insertColaboradorRecord(
  supabase: SupabaseClient,
  payload: {
    auth_user_id: string;
    nome_completo: string;
    email: string;
    papel: PapelColaborador;
    criado_por: string;
  }
): Promise<{ data: ColaboradorRecord | null; error: string | null }> {
  const { data, error } = await supabase
    .from("colaboradores")
    .insert({
      auth_user_id: payload.auth_user_id,
      nome_completo: payload.nome_completo,
      email: payload.email,
      papel: payload.papel,
      status: "ativo",
      criado_por: payload.criado_por,
    })
    .select(COLABORADOR_COLUMNS)
    .single();

  return {
    data: (data as ColaboradorRecord | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function updateColaboradorPapelRecord(
  supabase: SupabaseClient,
  id: string,
  papel: PapelColaborador
): Promise<{ data: ColaboradorRecord | null; error: string | null }> {
  const { data, error } = await supabase
    .from("colaboradores")
    .update({ papel })
    .eq("id", id)
    .eq("status", "ativo")
    .select(COLABORADOR_COLUMNS)
    .single();

  return {
    data: (data as ColaboradorRecord | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function markColaboradorInactiveRecord(
  supabase: SupabaseClient,
  id: string,
  desativadoPor: string
): Promise<{ data: ColaboradorRecord | null; error: string | null }> {
  const { data, error } = await supabase
    .from("colaboradores")
    .update({
      status: "inativo",
      desativado_em: new Date().toISOString(),
      desativado_por: desativadoPor,
    })
    .eq("id", id)
    .eq("status", "ativo")
    .select(COLABORADOR_COLUMNS)
    .single();

  return {
    data: (data as ColaboradorRecord | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function recordColaboradorAudit(
  supabase: SupabaseClient,
  params: AuditParams
): Promise<void> {
  const { error } = await supabase.rpc("registrar_auditoria", {
    p_acao: params.acao,
    p_entidade: params.entidade,
    p_entidade_id: params.entidadeId ?? null,
    p_cliente_id: null,
    p_caso_id: null,
    p_sucesso: params.sucesso,
    p_detalhes: {
      schema_version: 1,
      ...(params.detalhes ?? {}),
    },
    p_endereco_ip: params.enderecoIp ?? null,
    p_user_agent: params.userAgent ?? null,
    p_request_id: params.requestId,
  });

  if (error) {
    console.error("Falha ao registrar auditoria", {
      request_id: params.requestId,
      acao: params.acao,
      code: error.code,
    });
    throw new Error(`Audit logging failed (${params.acao})`);
  }
}
