import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  BeneficioConcreto,
  BeneficioPrevidenciario,
  CadUnicoStatus,
  EtapaDesfecho,
  GovBrSituacao,
  RepresentanteTipo,
  TelefoneAdicional,
  TelefoneTipo,
} from "@/shared/previdenciario";

export interface ClientePublicDTO {
  id: string;
  nome_completo: string;
  cpf_mascarado: string;
  data_nascimento: string | null;
  telefone: string | null;
  telefone_tipo?: TelefoneTipo;
  telefone_acompanhante?: string | null;
  nome_acompanhante?: string | null;
  vinculo_acompanhante?: string | null;
  telefones_adicionais?: TelefoneAdicional[];
  email: string | null;
  observacoes_gerais: string | null;
  cadunico_status?: CadUnicoStatus;
  cadunico_ultima_atualizacao?: string | null;
  indicador_id?: string | null;
  indicador_avulso?: string | null;
  cid_principal?: string | null;
  cids_secundarios?: string[];
  beneficio_interesse?: BeneficioPrevidenciario | null;
  beneficios_avaliados?: BeneficioConcreto[];
  contrato_assinado?: boolean;
  contrato_assinado_em?: string | null;
  procuracao_assinada?: boolean;
  procuracao_assinada_em?: string | null;
  possui_representante?: boolean;
  representante_tipo?: RepresentanteTipo | null;
  representante_nome?: string | null;
  representante_vinculo?: string | null;
  representante_cpf_mascarado?: string | null;
  govbr_situacao?: GovBrSituacao;
  govbr_observacao?: string | null;
  sem_indicador?: boolean;
  criado_em: string;
  atualizado_em: string;
}

export interface CarteiraClienteDTO extends ClientePublicDTO {
  telefone_tipo: TelefoneTipo;
  telefone_acompanhante: string | null;
  nome_acompanhante: string | null;
  vinculo_acompanhante: string | null;
  telefones_adicionais: TelefoneAdicional[];
  cadunico_status: CadUnicoStatus;
  cadunico_ultima_atualizacao: string | null;
  indicador_id: string | null;
  indicador_nome: string | null;
  indicador_avulso: string | null;
  cid_principal: string | null;
  cids_secundarios: string[];
  beneficio_interesse: BeneficioPrevidenciario | null;
  beneficios_avaliados: BeneficioConcreto[];
  beneficios: BeneficioPrevidenciario[];
  contrato_assinado: boolean;
  contrato_assinado_em: string | null;
  procuracao_assinada: boolean;
  procuracao_assinada_em: string | null;
  possui_senha_gov?: boolean;
  possui_representante?: boolean;
  representante_tipo?: RepresentanteTipo | null;
  representante_nome?: string | null;
  representante_vinculo?: string | null;
  representante_cpf_mascarado?: string | null;
  govbr_situacao?: GovBrSituacao;
  govbr_observacao?: string | null;
  sem_indicador?: boolean;
  ultima_etapa_desfecho?: EtapaDesfecho | null;
  total_casos: number;
  total_mensagens: number;
}

const CLIENTE_PUBLIC_COLUMNS =
  "id, nome_completo, cpf_mascarado, data_nascimento, telefone, telefone_tipo, telefone_acompanhante, nome_acompanhante, vinculo_acompanhante, telefones_adicionais, email, observacoes_gerais, cadunico_status, cadunico_ultima_atualizacao, indicador_id, indicador_avulso, cid_principal, cids_secundarios, beneficio_interesse, beneficios_avaliados, contrato_assinado, contrato_assinado_em, procuracao_assinada, procuracao_assinada_em, possui_representante, representante_tipo, representante_nome, representante_vinculo, representante_cpf_mascarado, govbr_situacao, govbr_observacao, sem_indicador, criado_em, atualizado_em";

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

export async function listCarteiraClientesRpc(
  supabase: SupabaseClient,
  options: {
    q?: string;
    beneficio?: BeneficioPrevidenciario;
    limit?: number;
    offset?: number;
  } = {}
): Promise<{ data: CarteiraClienteDTO[]; error: string | null }> {
  const { data, error } = await supabase.rpc("listar_carteira_clientes", {
    p_q: options.q?.trim() || null,
    p_beneficio: options.beneficio ?? null,
    p_limit: options.limit ?? 100,
    p_offset: options.offset ?? 0,
  });

  const rows = ((data as CarteiraClienteDTO[] | null) ?? []).map((item) => ({
    ...item,
    total_casos: Number(item.total_casos ?? 0),
    total_mensagens: Number(item.total_mensagens ?? 0),
    beneficios: Array.isArray(item.beneficios) ? item.beneficios : [],
    beneficios_avaliados: Array.isArray(item.beneficios_avaliados)
      ? item.beneficios_avaliados
      : [],
    telefones_adicionais: Array.isArray(item.telefones_adicionais)
      ? item.telefones_adicionais
      : [],
    cids_secundarios: Array.isArray(item.cids_secundarios)
      ? item.cids_secundarios
      : [],
  }));

  return {
    data: rows,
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
    telefone_tipo?: TelefoneTipo;
    telefone_acompanhante?: string | null;
    nome_acompanhante?: string | null;
    vinculo_acompanhante?: string | null;
    telefones_adicionais?: TelefoneAdicional[];
    email: string | null;
    observacoes_gerais: string | null;
    cadunico_status?: CadUnicoStatus;
    cadunico_ultima_atualizacao?: string | null;
    indicador_id?: string | null;
    indicador_avulso?: string | null;
    cid_principal?: string | null;
    cids_secundarios?: string[];
    beneficio_interesse?: BeneficioPrevidenciario | null;
    beneficios_avaliados?: BeneficioConcreto[];
    possui_representante?: boolean;
    representante_tipo?: RepresentanteTipo | null;
    representante_nome?: string | null;
    representante_vinculo?: string | null;
    representante_cpf?: string | null;
    govbr_situacao?: GovBrSituacao;
    govbr_observacao?: string | null;
    sem_indicador?: boolean;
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

export async function updateClienteRecord(
  supabase: SupabaseClient,
  clienteId: string,
  payload: Record<string, unknown>
): Promise<{ data: ClientePublicDTO | null; error: string | null; code?: string }> {
  const { data, error } = await supabase
    .from("clientes")
    .update(payload)
    .eq("id", clienteId)
    .is("excluido_em", null)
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
