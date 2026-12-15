import type { SupabaseClient } from "@supabase/supabase-js";
import type { MesaAtendimento } from "@/shared/previdenciario";

export interface CargoEscritorioDTO {
  id: string;
  nome: string;
  mesa_padrao: MesaAtendimento | null;
  ativo: boolean;
  criado_em: string;
}

export interface AtendenteAtivoDTO {
  id: string;
  nome_completo: string;
  papel: string;
  cargo_id: string | null;
  cargo_nome: string | null;
  mesa_padrao: MesaAtendimento | null;
}

export async function listCargosAtivosRecords(
  supabase: SupabaseClient
): Promise<{ data: CargoEscritorioDTO[]; error: string | null }> {
  const { data, error } = await supabase
    .from("cargos_escritorio")
    .select("id, nome, mesa_padrao, ativo, criado_em")
    .eq("ativo", true)
    .order("nome", { ascending: true });

  return {
    data: (data as CargoEscritorioDTO[] | null) ?? [],
    error: error?.message ?? null,
  };
}

export async function insertCargoRecord(
  supabase: SupabaseClient,
  payload: {
    nome: string;
    mesa_padrao: MesaAtendimento | null;
    criado_por: string;
  }
): Promise<{ data: CargoEscritorioDTO | null; error: string | null; code?: string }> {
  const { data, error } = await supabase
    .from("cargos_escritorio")
    .insert(payload)
    .select("id, nome, mesa_padrao, ativo, criado_em")
    .single();

  return {
    data: (data as CargoEscritorioDTO | null) ?? null,
    error: error?.message ?? null,
    code: error?.code,
  };
}

export async function listAtendentesAtivosRpc(
  supabase: SupabaseClient
): Promise<{ data: AtendenteAtivoDTO[]; error: string | null }> {
  const { data, error } = await supabase.rpc("listar_atendentes_ativos");
  return {
    data: (data as AtendenteAtivoDTO[] | null) ?? [],
    error: error?.message ?? null,
  };
}

export async function updateColaboradorCargoRecord(
  supabase: SupabaseClient,
  colaboradorId: string,
  cargoFuncaoId: string | null
): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from("colaboradores")
    .update({ cargo_funcao_id: cargoFuncaoId })
    .eq("id", colaboradorId);

  return { error: error?.message ?? null };
}
