import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  EsferaCaso,
  EspecieBeneficio,
  StatusCaso,
} from "@/modules/casos/schemas";

export interface CasoWithClienteRow {
  id: string;
  cliente_id: string;
  titulo: string;
  especie_beneficio: EspecieBeneficio;
  esfera: EsferaCaso;
  status: StatusCaso;
  numero_beneficio: string | null;
  protocolo_inss: string | null;
  numero_processo: string | null;
  der: string | null;
  prazo_fatal: string | null;
  responsavel_id: string | null;
  criado_em: string;
  atualizado_em: string;
  clientes:
    | {
        id: string;
        nome_completo: string;
        cpf_mascarado: string;
      }
    | {
        id: string;
        nome_completo: string;
        cpf_mascarado: string;
      }[]
    | null;
}

export interface CasoOperationalDTO {
  id: string;
  cliente_id: string;
  cliente_nome: string;
  cliente_cpf_mascarado: string;
  titulo: string;
  especie_beneficio: EspecieBeneficio;
  esfera: EsferaCaso;
  status: StatusCaso;
  numero_beneficio: string | null;
  protocolo_inss: string | null;
  numero_processo: string | null;
  der: string | null;
  prazo_fatal: string | null;
  responsavel_id: string | null;
  responsavel_nome: string | null;
  responsavel_status?: string | null;
  criado_em: string;
  atualizado_em: string;
}

export interface ColaboradorResumo {
  id: string;
  nome_completo: string;
  papel: string;
}

const CASO_SELECT =
  "id, cliente_id, titulo, especie_beneficio, esfera, status, numero_beneficio, protocolo_inss, numero_processo, der, prazo_fatal, responsavel_id, criado_em, atualizado_em, clientes!inner(id, nome_completo, cpf_mascarado)";

export function toCasoOperationalDTO(
  row: CasoWithClienteRow,
  colaboradoresMap: Map<string, string>
): CasoOperationalDTO {
  const clienteObj = Array.isArray(row.clientes)
    ? row.clientes[0]
    : row.clientes;

  return {
    id: row.id,
    cliente_id: row.cliente_id,
    cliente_nome: clienteObj?.nome_completo ?? "Cliente",
    cliente_cpf_mascarado: clienteObj?.cpf_mascarado ?? "***.***.***-**",
    titulo: row.titulo,
    especie_beneficio: row.especie_beneficio,
    esfera: row.esfera,
    status: row.status,
    numero_beneficio: row.numero_beneficio,
    protocolo_inss: row.protocolo_inss,
    numero_processo: row.numero_processo,
    der: row.der,
    prazo_fatal: row.prazo_fatal,
    responsavel_id: row.responsavel_id,
    responsavel_nome: row.responsavel_id
      ? (colaboradoresMap.get(row.responsavel_id) ?? null)
      : null,
    responsavel_status: row.responsavel_id ? "ativo" : null,
    criado_em: row.criado_em,
    atualizado_em: row.atualizado_em,
  };
}

export async function listColaboradoresResumoRpc(
  supabase: SupabaseClient
): Promise<{ data: ColaboradorResumo[]; error: string | null }> {
  const { data, error } = await supabase.rpc(
    "listar_colaboradores_ativos_resumo"
  );

  return {
    data: (data as ColaboradorResumo[] | null) ?? [],
    error: error?.message ?? null,
  };
}

export async function listCasosOperationalRecords(
  supabase: SupabaseClient,
  options: {
    status?: StatusCaso;
    filtro?: "todos" | "meus_casos" | "em_exigencia" | "vencendo_7d";
    q?: string;
    sevenDaysIso: string;
    limit?: number;
    offset?: number;
  }
): Promise<{ data: CasoOperationalDTO[]; error: string | null }> {
  const effectiveStatus =
    options.filtro === "em_exigencia" ? undefined : (options.status ?? null);

  const { data, error } = await supabase.rpc("buscar_casos_operacionais", {
    p_q: options.q?.trim() || null,
    p_status: effectiveStatus,
    p_filtro: options.filtro ?? "todos",
    p_data_limite_7d: options.sevenDaysIso,
    p_limit: options.limit ?? 100,
    p_offset: options.offset ?? 0,
  });

  return {
    data: (data as CasoOperationalDTO[] | null) ?? [],
    error: error?.message ?? null,
  };
}

export async function findCasoById(
  supabase: SupabaseClient,
  casoId: string
): Promise<{ data: CasoWithClienteRow | null; error: string | null }> {
  const { data, error } = await supabase
    .from("casos_previdenciarios")
    .select(CASO_SELECT)
    .eq("id", casoId)
    .maybeSingle();

  return {
    data: (data as CasoWithClienteRow | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function insertCasoRecord(
  supabase: SupabaseClient,
  payload: {
    cliente_id: string;
    titulo: string;
    especie_beneficio: EspecieBeneficio;
    esfera: EsferaCaso;
    status: StatusCaso;
    numero_beneficio: string | null;
    protocolo_inss: string | null;
    numero_processo: string | null;
    der: string | null;
    prazo_fatal: string | null;
    responsavel_id: string | null;
    atributos_extras: Record<string, unknown>;
    criado_por: string;
  }
): Promise<{ data: CasoWithClienteRow | null; error: string | null }> {
  const { data, error } = await supabase
    .from("casos_previdenciarios")
    .insert(payload)
    .select(CASO_SELECT)
    .single();

  return {
    data: (data as CasoWithClienteRow | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function updateCasoRecord(
  supabase: SupabaseClient,
  casoId: string,
  patch: Record<string, unknown>
): Promise<{ data: CasoWithClienteRow | null; error: string | null }> {
  const { data, error } = await supabase
    .from("casos_previdenciarios")
    .update(patch)
    .eq("id", casoId)
    .select(CASO_SELECT)
    .single();

  return {
    data: (data as CasoWithClienteRow | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function softDeleteCasoRpc(
  supabase: SupabaseClient,
  casoId: string,
  motivo: string
): Promise<{ error: string | null; code?: string }> {
  const { error } = await supabase.rpc("soft_delete_caso", {
    p_caso_id: casoId,
    p_motivo: motivo,
  });

  return {
    error: error?.message ?? null,
    code: error?.code,
  };
}
