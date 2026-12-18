import type { SupabaseClient } from "@supabase/supabase-js";

export interface IndicadorDTO {
  id: string;
  nome: string;
  telefone: string | null;
  observacoes: string | null;
  ativo: boolean;
  engajado: boolean;
  criado_em: string;
  atualizado_em: string;
}

const INDICADOR_COLUMNS =
  "id, nome, telefone, observacoes, ativo, engajado, criado_em, atualizado_em";

export async function listIndicadoresAtivosRecords(
  supabase: SupabaseClient
): Promise<{ data: IndicadorDTO[]; error: string | null }> {
  const { data, error } = await supabase
    .from("indicadores")
    .select(INDICADOR_COLUMNS)
    .eq("ativo", true)
    .order("nome", { ascending: true });

  return {
    data: (data as IndicadorDTO[] | null) ?? [],
    error: error?.message ?? null,
  };
}

export async function insertIndicadorRecord(
  supabase: SupabaseClient,
  payload: {
    nome: string;
    telefone: string | null;
    observacoes: string | null;
    engajado?: boolean;
    criado_por: string;
  }
): Promise<{ data: IndicadorDTO | null; error: string | null; code?: string }> {
  const { data, error } = await supabase
    .from("indicadores")
    .insert(payload)
    .select(INDICADOR_COLUMNS)
    .single();

  return {
    data: (data as IndicadorDTO | null) ?? null,
    error: error?.message ?? null,
    code: error?.code,
  };
}
