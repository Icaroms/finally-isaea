import type { SupabaseClient } from "@supabase/supabase-js";
import { findCasoById } from "@/modules/casos/repository";
import { findClienteAtivoById } from "@/modules/clientes/repository";
import type { SoftDeleteMotivoInput } from "@/modules/clientes/schemas";
import {
  findChatById,
  insertChatRecord,
  listChatByCasoRpc,
  softDeleteChatRpc,
  updateChatFixadaRecord,
  type ChatItemDTO,
} from "@/modules/chat/repository";
import type {
  CreateChatInput,
  ListChatQuery,
  UpdateChatFixadaInput,
} from "@/modules/chat/schemas";
import { recordDomainAudit, tryRecordDomainAudit } from "@/shared/audit";
import type { RequestMeta } from "@/shared/http";
import {
  AppServiceError,
  requireActiveColaborador,
} from "@/shared/service-error";

export async function listChatByCaso(
  supabase: SupabaseClient,
  casoId: string,
  query: ListChatQuery,
  meta: RequestMeta
): Promise<ChatItemDTO[]> {
  await requireActiveColaborador(supabase, meta);

  const { data: caso, error: casoError } = await findCasoById(supabase, casoId);
  if (casoError || !caso) {
    throw new AppServiceError(
      404,
      "CASO_NOT_FOUND",
      "Caso previdenciario nao encontrado.",
      meta.requestId
    );
  }

  const { data, error } = await listChatByCasoRpc(
    supabase,
    caso.cliente_id,
    caso.id,
    query.limit,
    query.offset
  );

  if (error) {
    throw new AppServiceError(
      500,
      "CHAT_LIST_FAILED",
      "Falha ao listar timeline interna do caso.",
      meta.requestId
    );
  }

  return data;
}

export async function listChatByCliente(
  supabase: SupabaseClient,
  clienteId: string,
  query: ListChatQuery,
  meta: RequestMeta
): Promise<ChatItemDTO[]> {
  await requireActiveColaborador(supabase, meta);

  const { data: cliente, error: clienteError } = await findClienteAtivoById(
    supabase,
    clienteId
  );
  if (clienteError || !cliente) {
    throw new AppServiceError(
      404,
      "CLIENTE_NOT_FOUND",
      "Cliente nao encontrado.",
      meta.requestId
    );
  }

  const { data, error } = await listChatByCasoRpc(
    supabase,
    cliente.id,
    null,
    query.limit,
    query.offset
  );

  if (error) {
    throw new AppServiceError(
      500,
      "CHAT_LIST_FAILED",
      "Falha ao listar historico de mensagens do cliente.",
      meta.requestId
    );
  }

  return data;
}

export async function createChatEntry(
  supabase: SupabaseClient,
  casoId: string,
  input: Omit<CreateChatInput, "tag_atendimento"> & {
    tag_atendimento?: CreateChatInput["tag_atendimento"];
  },
  meta: RequestMeta
): Promise<ChatItemDTO> {
  const actor = await requireActiveColaborador(supabase, meta);

  const { data: caso, error: casoError } = await findCasoById(supabase, casoId);
  if (casoError || !caso) {
    throw new AppServiceError(
      404,
      "CASO_NOT_FOUND",
      "Caso previdenciario nao encontrado.",
      meta.requestId
    );
  }

  const canPin =
    actor.papel === "admin" ||
    actor.papel === "advogado" ||
    actor.papel === "analista";
  const fixada = canPin ? input.fixada : false;

  const { data: created, error } = await insertChatRecord(supabase, {
    cliente_id: caso.cliente_id,
    caso_id: caso.id,
    mensagem: input.mensagem,
    tipo_evento: input.tipo_evento,
    tag_atendimento: input.tag_atendimento ?? "geral",
    fixada,
    criado_por: actor.id,
  });

  if (error || !created) {
    await tryRecordDomainAudit(supabase, {
      acao: "criar_atualizacao_chat",
      entidade: "atualizacoes_chat",
      clienteId: caso.cliente_id,
      casoId: caso.id,
      sucesso: false,
      detalhes: { motivo: "falha_insercao" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      400,
      "CHAT_CREATE_FAILED",
      "Nao foi possivel registrar atualizacao na timeline.",
      meta.requestId
    );
  }

  await recordDomainAudit(supabase, {
    acao: "criar_atualizacao_chat",
    entidade: "atualizacoes_chat",
    entidadeId: created.id,
    clienteId: created.cliente_id,
    casoId: created.caso_id,
    sucesso: true,
    detalhes: {
      tipo_evento: created.tipo_evento,
      tag_atendimento: created.tag_atendimento,
      fixada: created.fixada,
      tamanho_mensagem: created.mensagem.length,
    },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return {
    ...created,
    autor_nome: actor.nome_completo,
    autor_papel: actor.papel,
  };
}

export async function createChatEntryForCliente(
  supabase: SupabaseClient,
  clienteId: string,
  input: CreateChatInput,
  meta: RequestMeta
): Promise<ChatItemDTO> {
  const actor = await requireActiveColaborador(supabase, meta);

  const { data: cliente, error: clienteError } = await findClienteAtivoById(
    supabase,
    clienteId
  );
  if (clienteError || !cliente) {
    throw new AppServiceError(
      404,
      "CLIENTE_NOT_FOUND",
      "Cliente nao encontrado.",
      meta.requestId
    );
  }

  const canPin =
    actor.papel === "admin" ||
    actor.papel === "advogado" ||
    actor.papel === "analista";
  const fixada = canPin ? input.fixada : false;

  const { data: created, error } = await insertChatRecord(supabase, {
    cliente_id: cliente.id,
    caso_id: null,
    mensagem: input.mensagem,
    tipo_evento: input.tipo_evento,
    tag_atendimento: input.tag_atendimento,
    fixada,
    criado_por: actor.id,
  });

  if (error || !created) {
    await tryRecordDomainAudit(supabase, {
      acao: "criar_atualizacao_chat",
      entidade: "atualizacoes_chat",
      clienteId: cliente.id,
      sucesso: false,
      detalhes: { motivo: "falha_insercao" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      400,
      "CHAT_CREATE_FAILED",
      "Nao foi possivel registrar mensagem no historico do cliente.",
      meta.requestId
    );
  }

  await recordDomainAudit(supabase, {
    acao: "criar_atualizacao_chat",
    entidade: "atualizacoes_chat",
    entidadeId: created.id,
    clienteId: created.cliente_id,
    sucesso: true,
    detalhes: {
      tipo_evento: created.tipo_evento,
      tag_atendimento: created.tag_atendimento,
      fixada: created.fixada,
      tamanho_mensagem: created.mensagem.length,
    },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return {
    ...created,
    autor_nome: actor.nome_completo,
    autor_papel: actor.papel,
  };
}

export async function updateChatFixada(
  supabase: SupabaseClient,
  chatId: string,
  input: UpdateChatFixadaInput,
  meta: RequestMeta
): Promise<{ id: string; fixada: boolean }> {
  const actor = await requireActiveColaborador(supabase, meta);

  const { data: existing, error: findError } = await findChatById(
    supabase,
    chatId
  );

  if (findError || !existing) {
    throw new AppServiceError(
      404,
      "CHAT_NOT_FOUND",
      "Atualizacao da timeline nao encontrada.",
      meta.requestId
    );
  }

  if (
    actor.papel !== "admin" &&
    actor.papel !== "advogado" &&
    actor.papel !== "analista"
  ) {
    await tryRecordDomainAudit(supabase, {
      acao: "fixar_atualizacao_chat",
      entidade: "atualizacoes_chat",
      entidadeId: chatId,
      clienteId: existing.cliente_id,
      casoId: existing.caso_id,
      sucesso: false,
      detalhes: { motivo_erro: "papel_sem_permissao" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      403,
      "FORBIDDEN",
      "Seu papel nao permite fixar mensagens na timeline.",
      meta.requestId
    );
  }

  const { data: updated, error: updateError } = await updateChatFixadaRecord(
    supabase,
    chatId,
    input.fixada
  );

  if (updateError || !updated) {
    throw new AppServiceError(
      400,
      "CHAT_UPDATE_FAILED",
      "Nao foi possivel atualizar fixacao da mensagem.",
      meta.requestId
    );
  }

  await recordDomainAudit(supabase, {
    acao: "fixar_atualizacao_chat",
    entidade: "atualizacoes_chat",
    entidadeId: updated.id,
    clienteId: updated.cliente_id,
    casoId: updated.caso_id,
    sucesso: true,
    detalhes: { fixada: updated.fixada },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return { id: updated.id, fixada: updated.fixada };
}

export async function softDeleteChatEntry(
  supabase: SupabaseClient,
  chatId: string,
  input: SoftDeleteMotivoInput,
  meta: RequestMeta
): Promise<{ ok: true }> {
  const actor = await requireActiveColaborador(supabase, meta);

  if (actor.papel !== "admin" && actor.papel !== "advogado") {
    await tryRecordDomainAudit(supabase, {
      acao: "soft_delete_chat",
      entidade: "atualizacoes_chat",
      entidadeId: chatId,
      sucesso: false,
      detalhes: { motivo_erro: "papel_sem_permissao" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      403,
      "FORBIDDEN",
      "Apenas admin ou advogado podem excluir mensagens da timeline.",
      meta.requestId
    );
  }

  const { error, code } = await softDeleteChatRpc(
    supabase,
    chatId,
    input.motivo
  );

  if (error) {
    const isNotFound = code === "P0002";

    await tryRecordDomainAudit(supabase, {
      acao: "soft_delete_chat",
      entidade: "atualizacoes_chat",
      entidadeId: chatId,
      sucesso: false,
      detalhes: { motivo_erro: isNotFound ? "nao_encontrado" : "erro_rpc" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      code === "42501" ? 403 : isNotFound ? 404 : 400,
      isNotFound ? "NOT_FOUND" : "CHAT_DELETE_FAILED",
      isNotFound
        ? "Mensagem nao encontrada ou ja excluida."
        : "Nao foi possivel excluir a mensagem.",
      meta.requestId
    );
  }

  return { ok: true };
}
