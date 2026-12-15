import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  BeneficioConcreto,
  BeneficioPrevidenciario,
  MesaAtendimento,
  TelefoneTipo,
} from "@/shared/previdenciario";

export type StatusAtendimento =
  | "aguardando"
  | "em_atendimento"
  | "atendido"
  | "cancelado";

export interface AtendimentoDiaDTO {
  id: string;
  visita_id: string;
  cliente_id: string;
  cliente_nome: string;
  cliente_cpf_mascarado: string;
  cliente_data_nascimento: string | null;
  cliente_telefone: string | null;
  cliente_telefone_tipo: TelefoneTipo;
  cliente_beneficio_interesse: BeneficioPrevidenciario | null;
  cliente_indicador_nome: string | null;
  cliente_contrato_assinado: boolean;
  cliente_procuracao_assinada: boolean;
  mesa_destino: MesaAtendimento;
  status: StatusAtendimento;
  beneficio_foco: BeneficioPrevidenciario | null;
  observacao_recepcao: string | null;
  resumo_atendimento: string | null;
  recepcionista_id: string;
  recepcionista_nome: string;
  atendente_id: string | null;
  atendente_nome: string | null;
  atendente_cargo: string | null;
  atendente_alvo_id: string | null;
  atendente_alvo_nome: string | null;
  atendente_alvo_cargo: string | null;
  chegou_em: string;
  iniciou_atendimento_em: string | null;
  finalizou_atendimento_em: string | null;
  encerrado_automaticamente: boolean;
  server_now: string;
}

export interface AtendimentoInsertRow {
  id: string;
  visita_id: string;
  cliente_id: string;
  mesa_destino: MesaAtendimento;
  status: StatusAtendimento;
  beneficio_foco: BeneficioPrevidenciario | null;
  observacao_recepcao: string | null;
  chegou_em: string;
}

export async function listAtendimentosDiaRpc(
  supabase: SupabaseClient,
  options: { data?: string | null; mesa?: MesaAtendimento | null } = {}
): Promise<{ data: AtendimentoDiaDTO[]; error: string | null }> {
  const { data, error } = await supabase.rpc("listar_atendimentos_dia", {
    p_data: options.data ?? null,
    p_mesa: options.mesa ?? null,
  });

  return {
    data: (data as AtendimentoDiaDTO[] | null) ?? [],
    error: error?.message ?? null,
  };
}

export async function insertAtendimentoRecord(
  supabase: SupabaseClient,
  payload: {
    cliente_id: string;
    mesa_destino: MesaAtendimento;
    beneficio_foco: BeneficioPrevidenciario | null;
    observacao_recepcao: string | null;
    recepcionista_id: string;
    criado_por: string;
  }
): Promise<{
  data: AtendimentoInsertRow | null;
  error: string | null;
  code?: string;
}> {
  const { data, error } = await supabase
    .from("atendimentos_recepcao")
    .insert(payload)
    .select(
      "id, visita_id, cliente_id, mesa_destino, status, beneficio_foco, observacao_recepcao, chegou_em"
    )
    .single();

  return {
    data: (data as AtendimentoInsertRow | null) ?? null,
    error: error?.message ?? null,
    code: error?.code,
  };
}

export async function puxarAtendimentoRpc(
  supabase: SupabaseClient,
  atendimentoId: string,
  atendenteId: string | null = null
): Promise<{
  data: {
    id: string;
    cliente_id: string;
    mesa_destino: MesaAtendimento;
    status: StatusAtendimento;
    atendente_id: string;
    iniciou_atendimento_em: string;
  } | null;
  error: string | null;
  code?: string;
}> {
  const { data, error } = await supabase.rpc("puxar_atendimento_comercial", {
    p_atendimento_id: atendimentoId,
    p_atendente_id: atendenteId,
  });

  const row = Array.isArray(data) ? data[0] : data;
  return {
    data: (row ?? null) as {
      id: string;
      cliente_id: string;
      mesa_destino: MesaAtendimento;
      status: StatusAtendimento;
      atendente_id: string;
      iniciou_atendimento_em: string;
    } | null,
    error: error?.message ?? null,
    code: error?.code,
  };
}

export async function finalizarAtendimentoRpc(
  supabase: SupabaseClient,
  atendimentoId: string,
  resumo: string | null,
  encaminharMesa: MesaAtendimento | null,
  beneficiosAvaliados: BeneficioConcreto[] | null = null,
  contratoAssinado: boolean | null = null,
  procuracaoAssinada: boolean | null = null
): Promise<{
  data: {
    id: string;
    status: StatusAtendimento;
    finalizou_atendimento_em: string;
    encaminhado_id: string | null;
  } | null;
  error: string | null;
  code?: string;
}> {
  const { data, error } = await supabase.rpc(
    "finalizar_atendimento_comercial",
    {
      p_atendimento_id: atendimentoId,
      p_resumo: resumo,
      p_encaminhar_mesa: encaminharMesa,
      p_beneficios_avaliados:
        beneficiosAvaliados && beneficiosAvaliados.length > 0
          ? beneficiosAvaliados
          : null,
      p_contrato_assinado: contratoAssinado,
      p_procuracao_assinada: procuracaoAssinada,
    }
  );

  const row = Array.isArray(data) ? data[0] : data;
  return {
    data: (row ?? null) as {
      id: string;
      status: StatusAtendimento;
      finalizou_atendimento_em: string;
      encaminhado_id: string | null;
    } | null,
    error: error?.message ?? null,
    code: error?.code,
  };
}

export async function cancelarAtendimentoRpc(
  supabase: SupabaseClient,
  atendimentoId: string,
  motivo: string
): Promise<{ error: string | null; code?: string }> {
  const { error } = await supabase.rpc("cancelar_atendimento_recepcao", {
    p_atendimento_id: atendimentoId,
    p_motivo: motivo,
  });

  return {
    error: error?.message ?? null,
    code: error?.code,
  };
}

export async function redirecionarAtendimentoRpc(
  supabase: SupabaseClient,
  atendimentoId: string,
  novaMesa: MesaAtendimento,
  atendenteAlvoId: string | null = null
): Promise<{
  data: {
    id: string;
    mesa_destino: MesaAtendimento;
    atendente_alvo_id: string | null;
  } | null;
  error: string | null;
  code?: string;
}> {
  const { data, error } = await supabase.rpc(
    "redirecionar_atendimento_aguardando",
    {
      p_atendimento_id: atendimentoId,
      p_nova_mesa: novaMesa,
      p_atendente_alvo_id: atendenteAlvoId,
    }
  );

  const row = Array.isArray(data) ? data[0] : data;
  return {
    data: (row ?? null) as {
      id: string;
      mesa_destino: MesaAtendimento;
      atendente_alvo_id: string | null;
    } | null,
    error: error?.message ?? null,
    code: error?.code,
  };
}
