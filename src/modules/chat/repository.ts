import type { SupabaseClient } from "@supabase/supabase-js";
import type { TipoEventoChat } from "@/modules/chat/schemas";
import type { TagAtendimento } from "@/shared/previdenciario";

export interface ChatItemDTO {
  id: string;
  cliente_id: string;
  caso_id: string | null;
  mensagem: string;
  tipo_evento: TipoEventoChat;
  tag_atendimento: TagAtendimento;
  fixada: boolean;
  criado_em: string;
  atualizado_em: string;
  criado_por: string;
  autor_nome: string;
  autor_papel: string;
}

export interface ChatRow {
  id: string;
  cliente_id: string;
  caso_id: string | null;
  mensagem: string;
  tipo_evento: TipoEventoChat;
  tag_atendimento: TagAtendimento;
  fixada: boolean;
  criado_em: string;
  atualizado_em: string;
  criado_por: string;
}

const CHAT_ROW_COLUMNS =
  "id, cliente_id, caso_id, mensagem, tipo_evento, tag_atendimento, fixada, criado_em, atualizado_em, criado_por";

export async function listChatByCasoRpc(
  supabase: SupabaseClient,
  clienteId: string,
  casoId: string | null,
  limit = 100,
  offset = 0
): Promise<{ data: ChatItemDTO[]; error: string | null }> {
  const { data, error } = await supabase.rpc("listar_atualizacoes_chat", {
    p_cliente_id: clienteId,
    p_caso_id: casoId,
    p_limit: limit,
    p_offset: offset,
  });

  return {
    data: (data as ChatItemDTO[] | null) ?? [],
    error: error?.message ?? null,
  };
}

export async function findChatById(
  supabase: SupabaseClient,
  chatId: string
): Promise<{ data: ChatRow | null; error: string | null }> {
  const { data, error } = await supabase
    .from("atualizacoes_chat")
    .select(CHAT_ROW_COLUMNS)
    .eq("id", chatId)
    .is("excluido_em", null)
    .maybeSingle();

  return {
    data: (data as ChatRow | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function insertChatRecord(
  supabase: SupabaseClient,
  payload: {
    cliente_id: string;
    caso_id: string | null;
    mensagem: string;
    tipo_evento: TipoEventoChat;
    tag_atendimento: TagAtendimento;
    fixada: boolean;
    criado_por: string;
  }
): Promise<{ data: ChatRow | null; error: string | null }> {
  const { data, error } = await supabase
    .from("atualizacoes_chat")
    .insert(payload)
    .select(CHAT_ROW_COLUMNS)
    .single();

  return {
    data: (data as ChatRow | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function updateChatFixadaRecord(
  supabase: SupabaseClient,
  chatId: string,
  fixada: boolean
): Promise<{ data: ChatRow | null; error: string | null }> {
  const { data, error } = await supabase
    .from("atualizacoes_chat")
    .update({ fixada })
    .eq("id", chatId)
    .is("excluido_em", null)
    .select(CHAT_ROW_COLUMNS)
    .single();

  return {
    data: (data as ChatRow | null) ?? null,
    error: error?.message ?? null,
  };
}

export async function softDeleteChatRpc(
  supabase: SupabaseClient,
  chatId: string,
  motivo: string
): Promise<{ error: string | null; code?: string }> {
  const { error } = await supabase.rpc("soft_delete_atualizacao_chat", {
    p_chat_id: chatId,
    p_motivo: motivo,
  });

  return {
    error: error?.message ?? null,
    code: error?.code,
  };
}
