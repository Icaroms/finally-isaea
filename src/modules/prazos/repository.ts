import type { SupabaseClient } from "@supabase/supabase-js";
import type { StatusPrazo, TipoPrazo } from "@/modules/prazos/schemas";

export interface PrazoRow {
  id: string;
  caso_id: string;
  cliente_id: string;
  tipo: TipoPrazo;
  titulo: string;
  descricao: string | null;
  data_limite: string;
  status: StatusPrazo;
  responsavel_id: string | null;
  concluido_em: string | null;
  criado_em: string;
  atualizado_em: string;
}

const PRAZO_COLUMNS =
  "id, caso_id, cliente_id, tipo, titulo, descricao, data_limite, status, responsavel_id, concluido_em, criado_em, atualizado_em";

export async function listPrazosByCasoRecord(
  supabase: SupabaseClient,
  casoId: string
): Promise<{ data: PrazoRow[]; error: string | null }> {
  const { data, error } = await supabase
    .from("prazos_eventos")
    .select(PRAZO_COLUMNS)
    .eq("caso_id", casoId)
    .order("data_limite", { ascending: true });

  return {
    data: (data as PrazoRow[] | null) ?? [],
    error: error?.message ?? null,
  };
}

export async function findPrazoById(
  supabase: SupabaseClient,
  prazoId: string
): Promise<{ data: PrazoRow | null; error: string | null }> {
  const { data, error } = await supabase
    .from("prazos_eventos")
    .select(PRAZO_COLUMNS)
    .eq("id", prazoId)
    .maybeSingle();

  return {
    data: (data as PrazoRow | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function insertPrazoRecord(
  supabase: SupabaseClient,
  payload: {
    caso_id: string;
    cliente_id: string;
    tipo: TipoPrazo;
    titulo: string;
    descricao: string | null;
    data_limite: string;
    responsavel_id: string | null;
    criado_por: string;
  }
): Promise<{ data: PrazoRow | null; error: string | null }> {
  const { data, error } = await supabase
    .from("prazos_eventos")
    .insert({
      ...payload,
      status: "pendente",
    })
    .select(PRAZO_COLUMNS)
    .single();

  return {
    data: (data as PrazoRow | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function updatePrazoRecord(
  supabase: SupabaseClient,
  prazoId: string,
  patch: Record<string, unknown>
): Promise<{ data: PrazoRow | null; error: string | null }> {
  const { data, error } = await supabase
    .from("prazos_eventos")
    .update(patch)
    .eq("id", prazoId)
    .select(PRAZO_COLUMNS)
    .single();

  return {
    data: (data as PrazoRow | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function softDeletePrazoRpc(
  supabase: SupabaseClient,
  prazoId: string,
  motivo: string
): Promise<{ error: string | null; code?: string }> {
  const { error } = await supabase.rpc("soft_delete_prazo", {
    p_prazo_id: prazoId,
    p_motivo: motivo,
  });

  return {
    error: error?.message ?? null,
    code: error?.code,
  };
}
