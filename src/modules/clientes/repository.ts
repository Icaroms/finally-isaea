import type { SupabaseClient } from "@supabase/supabase-js";

export interface ClientePublicDTO {
  id: string;
  nome_completo: string;
  cpf_mascarado: string;
  data_nascimento: string | null;
  telefone: string | null;
  email: string | null;
  observacoes_gerais: string | null;
  criado_em: string;
  atualizado_em: string;
}

const CLIENTE_PUBLIC_COLUMNS =
  "id, nome_completo, cpf_mascarado, data_nascimento, telefone, email, observacoes_gerais, criado_em, atualizado_em";

export async function listClientesAtivosRecords(
  supabase: SupabaseClient,
  options: { q?: string; limit?: number; offset?: number } = {}
): Promise<{ data: ClientePublicDTO[]; error: string | null }> {
  const { data, error } = await supabase.rpc("buscar_clientes_ativos", {
    p_q: options.q?.trim() || null,
    p_limit: options.limit ?? 50,
    p_offset: options.offset ?? 0,
  });

  return {
    data: (data as ClientePublicDTO[] | null) ?? [],
    error: error?.message ?? null,
  };
}

export async function findClienteAtivoById(
  supabase: SupabaseClient,
  id: string
): Promise<{ data: ClientePublicDTO | null; error: string | null }> {
  const { data, error } = await supabase
    .from("clientes")
    .select(CLIENTE_PUBLIC_COLUMNS)
    .eq("id", id)
    .maybeSingle();

  return {
    data: (data as ClientePublicDTO | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function insertClienteRecord(
  supabase: SupabaseClient,
  payload: {
    nome_completo: string;
    cpf: string;
    data_nascimento: string | null;
    telefone: string | null;
    email: string | null;
    observacoes_gerais: string | null;
    criado_por: string;
  }
): Promise<{ data: ClientePublicDTO | null; error: string | null; code?: string }> {
  const { data, error } = await supabase
    .from("clientes")
    .insert(payload)
    .select(CLIENTE_PUBLIC_COLUMNS)
    .single();

  return {
    data: (data as ClientePublicDTO | null) ?? null,
    error: error?.message ?? null,
    code: error?.code,
  };
}

export async function softDeleteClienteRpc(
  supabase: SupabaseClient,
  clienteId: string,
  motivo: string
): Promise<{ error: string | null; code?: string }> {
  const { error } = await supabase.rpc("soft_delete_cliente", {
    p_cliente_id: clienteId,
    p_motivo: motivo,
  });

  return {
    error: error?.message ?? null,
    code: error?.code,
  };
}
