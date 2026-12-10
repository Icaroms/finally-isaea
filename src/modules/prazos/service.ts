import type { SupabaseClient } from "@supabase/supabase-js";
import { findCasoById } from "@/modules/casos/repository";
import type { SoftDeleteMotivoInput } from "@/modules/clientes/schemas";
import {
  findPrazoById,
  insertPrazoRecord,
  listPrazosByCasoRecord,
  softDeletePrazoRpc,
  updatePrazoRecord,
  type PrazoRow,
} from "@/modules/prazos/repository";
import type {
  CreatePrazoInput,
  UpdatePrazoInput,
} from "@/modules/prazos/schemas";
import { recordDomainAudit, tryRecordDomainAudit } from "@/shared/audit";
import type { RequestMeta } from "@/shared/http";
import {
  AppServiceError,
  requireActiveColaborador,
} from "@/shared/service-error";

export async function listPrazosByCaso(
  supabase: SupabaseClient,
  casoId: string,
  meta: RequestMeta
): Promise<PrazoRow[]> {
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

  const { data, error } = await listPrazosByCasoRecord(supabase, casoId);
  if (error) {
    throw new AppServiceError(
      500,
      "PRAZOS_LIST_FAILED",
      "Falha ao listar prazos do caso.",
      meta.requestId
    );
  }

  return data;
}

export async function createPrazo(
  supabase: SupabaseClient,
  casoId: string,
  input: CreatePrazoInput,
  meta: RequestMeta
): Promise<PrazoRow> {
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

  const { data: created, error } = await insertPrazoRecord(supabase, {
    caso_id: caso.id,
    cliente_id: caso.cliente_id,
    tipo: input.tipo,
    titulo: input.titulo,
    descricao: input.descricao ?? null,
    data_limite: input.data_limite,
    responsavel_id: input.responsavel_id ?? caso.responsavel_id ?? actor.id,
    criado_por: actor.id,
  });

  if (error || !created) {
    const isInactiveResp = error?.includes("colaborador ativo");

    await tryRecordDomainAudit(supabase, {
      acao: "criar_prazo",
      entidade: "prazos_eventos",
      clienteId: caso.cliente_id,
      casoId: caso.id,
      sucesso: false,
      detalhes: {
        motivo: isInactiveResp ? "responsavel_inativo" : "falha_insercao",
      },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      400,
      isInactiveResp ? "INACTIVE_RESPONSIBLE" : "PRAZO_CREATE_FAILED",
      isInactiveResp
        ? "Responsavel selecionado nao esta ativo."
        : "Nao foi possivel registrar o prazo.",
      meta.requestId
    );
  }

  await recordDomainAudit(supabase, {
    acao: "criar_prazo",
    entidade: "prazos_eventos",
    entidadeId: created.id,
    clienteId: created.cliente_id,
    casoId: created.caso_id,
    sucesso: true,
    detalhes: { tipo: created.tipo, data_limite: created.data_limite },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return created;
}

export async function updatePrazo(
  supabase: SupabaseClient,
  prazoId: string,
  input: UpdatePrazoInput,
  meta: RequestMeta
): Promise<PrazoRow> {
  await requireActiveColaborador(supabase, meta);

  const { data: existing, error: findError } = await findPrazoById(
    supabase,
    prazoId
  );

  if (findError || !existing) {
    throw new AppServiceError(
      404,
      "PRAZO_NOT_FOUND",
      "Prazo nao encontrado.",
      meta.requestId
    );
  }

  const { data: updated, error } = await updatePrazoRecord(
    supabase,
    prazoId,
    input
  );

  if (error || !updated) {
    await tryRecordDomainAudit(supabase, {
      acao: "atualizar_prazo",
      entidade: "prazos_eventos",
      entidadeId: prazoId,
      clienteId: existing.cliente_id,
      casoId: existing.caso_id,
      sucesso: false,
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      400,
      "PRAZO_UPDATE_FAILED",
      "Nao foi possivel atualizar o prazo.",
      meta.requestId
    );
  }

  await recordDomainAudit(supabase, {
    acao: "atualizar_prazo",
    entidade: "prazos_eventos",
    entidadeId: updated.id,
    clienteId: updated.cliente_id,
    casoId: updated.caso_id,
    sucesso: true,
    detalhes: {
      status_anterior: existing.status,
      status_novo: updated.status,
    },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return updated;
}

export async function softDeletePrazo(
  supabase: SupabaseClient,
  prazoId: string,
  input: SoftDeleteMotivoInput,
  meta: RequestMeta
): Promise<{ ok: true }> {
  const actor = await requireActiveColaborador(supabase, meta);

  if (actor.papel !== "admin" && actor.papel !== "advogado") {
    await tryRecordDomainAudit(supabase, {
      acao: "soft_delete_prazo",
      entidade: "prazos_eventos",
      entidadeId: prazoId,
      sucesso: false,
      detalhes: { motivo_erro: "papel_sem_permissao" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      403,
      "FORBIDDEN",
      "Apenas admin ou advogado podem excluir prazos.",
      meta.requestId
    );
  }

  const { error, code } = await softDeletePrazoRpc(
    supabase,
    prazoId,
    input.motivo
  );

  if (error) {
    const isNotFound = code === "P0002";

    await tryRecordDomainAudit(supabase, {
      acao: "soft_delete_prazo",
      entidade: "prazos_eventos",
      entidadeId: prazoId,
      sucesso: false,
      detalhes: { motivo_erro: isNotFound ? "nao_encontrado" : "erro_rpc" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      code === "42501" ? 403 : isNotFound ? 404 : 400,
      isNotFound ? "NOT_FOUND" : "PRAZO_DELETE_FAILED",
      isNotFound
        ? "Prazo nao encontrado ou ja excluido."
        : "Nao foi possivel excluir o prazo.",
      meta.requestId
    );
  }

  return { ok: true };
}
