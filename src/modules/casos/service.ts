import type { SupabaseClient } from "@supabase/supabase-js";
import { findClienteAtivoById } from "@/modules/clientes/repository";
import type { SoftDeleteMotivoInput } from "@/modules/clientes/schemas";
import {
  findCasoById,
  insertCasoRecord,
  listCasosOperationalRecords,
  listColaboradoresResumoRpc,
  softDeleteCasoRpc,
  toCasoOperationalDTO,
  updateCasoRecord,
  type CasoOperationalDTO,
} from "@/modules/casos/repository";
import type {
  CreateCasoInput,
  ListCasosFilter,
  UpdateCasoInput,
} from "@/modules/casos/schemas";
import { recordDomainAudit, tryRecordDomainAudit } from "@/shared/audit";
import { normalizeCpf } from "@/shared/cpf";
import { getSaoPauloDateIso } from "@/shared/dates";
import type { RequestMeta } from "@/shared/http";
import {
  AppServiceError,
  requireActiveColaborador,
} from "@/shared/service-error";

async function buildColaboradoresMap(
  supabase: SupabaseClient
): Promise<Map<string, string>> {
  const { data } = await listColaboradoresResumoRpc(supabase);
  const map = new Map<string, string>();
  for (const colab of data) {
    map.set(colab.id, colab.nome_completo);
  }
  return map;
}

export async function listCasos(
  supabase: SupabaseClient,
  filter: ListCasosFilter,
  meta: RequestMeta
): Promise<CasoOperationalDTO[]> {
  await requireActiveColaborador(supabase, meta);

  const { data, error } = await listCasosOperationalRecords(supabase, {
    status: filter.status,
    filtro: filter.filtro,
    q: filter.q,
    sevenDaysIso: getSaoPauloDateIso(7),
    limit: filter.limit,
    offset: filter.offset,
  });

  if (error) {
    throw new AppServiceError(
      500,
      "CASOS_LIST_FAILED",
      "Falha ao listar casos previdenciarios.",
      meta.requestId
    );
  }

  const digits = normalizeCpf(filter.q ?? "");
  if (digits.length === 11) {
    await tryRecordDomainAudit(supabase, {
      acao: "consultar_casos_por_cpf",
      entidade: "casos_previdenciarios",
      clienteId: data[0]?.cliente_id ?? null,
      sucesso: true,
      detalhes: { encontrados: data.length },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  return data;
}

export async function createCaso(
  supabase: SupabaseClient,
  input: CreateCasoInput,
  meta: RequestMeta
): Promise<CasoOperationalDTO> {
  const actor = await requireActiveColaborador(supabase, meta);

  const { data: cliente, error: clienteError } = await findClienteAtivoById(
    supabase,
    input.cliente_id
  );

  if (clienteError || !cliente) {
    throw new AppServiceError(
      404,
      "CLIENTE_NOT_FOUND",
      "Cliente informado nao encontrado ou excluido.",
      meta.requestId
    );
  }

  const { data: created, error: insertError } = await insertCasoRecord(
    supabase,
    {
      cliente_id: input.cliente_id,
      titulo: input.titulo,
      especie_beneficio: input.especie_beneficio,
      esfera: input.esfera,
      status: input.status,
      numero_beneficio: input.numero_beneficio ?? null,
      protocolo_inss: input.protocolo_inss ?? null,
      numero_processo: input.numero_processo ?? null,
      der: input.der ?? null,
      prazo_fatal: input.prazo_fatal ?? null,
      responsavel_id: input.responsavel_id ?? actor.id,
      atributos_extras: input.atributos_extras ?? { schema_version: 1 },
      criado_por: actor.id,
    }
  );

  if (insertError || !created) {
    const isInactiveResp = insertError?.includes("colaborador ativo");

    await tryRecordDomainAudit(supabase, {
      acao: "criar_caso",
      entidade: "casos_previdenciarios",
      clienteId: input.cliente_id,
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
      isInactiveResp ? "INACTIVE_RESPONSIBLE" : "CASO_CREATE_FAILED",
      isInactiveResp
        ? "Responsavel selecionado nao esta ativo."
        : "Nao foi possivel cadastrar o caso previdenciario.",
      meta.requestId
    );
  }

  await recordDomainAudit(supabase, {
    acao: "criar_caso",
    entidade: "casos_previdenciarios",
    entidadeId: created.id,
    clienteId: created.cliente_id,
    casoId: created.id,
    sucesso: true,
    detalhes: { especie: created.especie_beneficio, esfera: created.esfera },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  const colaboradoresMap = await buildColaboradoresMap(supabase);
  return toCasoOperationalDTO(created, colaboradoresMap);
}

export async function updateCaso(
  supabase: SupabaseClient,
  casoId: string,
  input: UpdateCasoInput,
  meta: RequestMeta
): Promise<CasoOperationalDTO> {
  await requireActiveColaborador(supabase, meta);

  const { data: existing, error: findError } = await findCasoById(
    supabase,
    casoId
  );

  if (findError || !existing) {
    throw new AppServiceError(
      404,
      "CASO_NOT_FOUND",
      "Caso previdenciario nao encontrado.",
      meta.requestId
    );
  }

  const { data: updated, error: updateError } = await updateCasoRecord(
    supabase,
    casoId,
    input
  );

  if (updateError || !updated) {
    const isInactiveResp = updateError?.includes("colaborador ativo");

    await tryRecordDomainAudit(supabase, {
      acao: "atualizar_caso",
      entidade: "casos_previdenciarios",
      entidadeId: casoId,
      clienteId: existing.cliente_id,
      casoId,
      sucesso: false,
      detalhes: {
        motivo: isInactiveResp ? "responsavel_inativo" : "falha_atualizacao",
      },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      400,
      isInactiveResp ? "INACTIVE_RESPONSIBLE" : "CASO_UPDATE_FAILED",
      isInactiveResp
        ? "Responsavel selecionado nao esta ativo."
        : "Nao foi possivel atualizar o caso.",
      meta.requestId
    );
  }

  await recordDomainAudit(supabase, {
    acao: "atualizar_caso",
    entidade: "casos_previdenciarios",
    entidadeId: updated.id,
    clienteId: updated.cliente_id,
    casoId: updated.id,
    sucesso: true,
    detalhes: {
      campos: Object.keys(input),
      status_anterior: existing.status,
      status_novo: updated.status,
    },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  const colaboradoresMap = await buildColaboradoresMap(supabase);
  return toCasoOperationalDTO(updated, colaboradoresMap);
}

export async function softDeleteCaso(
  supabase: SupabaseClient,
  casoId: string,
  input: SoftDeleteMotivoInput,
  meta: RequestMeta
): Promise<{ ok: true }> {
  const actor = await requireActiveColaborador(supabase, meta);

  if (actor.papel !== "admin" && actor.papel !== "advogado") {
    await tryRecordDomainAudit(supabase, {
      acao: "soft_delete_caso",
      entidade: "casos_previdenciarios",
      entidadeId: casoId,
      casoId,
      sucesso: false,
      detalhes: { motivo_erro: "papel_sem_permissao" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      403,
      "FORBIDDEN",
      "Apenas admin ou advogado podem excluir casos.",
      meta.requestId
    );
  }

  const { error, code } = await softDeleteCasoRpc(
    supabase,
    casoId,
    input.motivo
  );

  if (error) {
    const isNotFound = code === "P0002";

    await tryRecordDomainAudit(supabase, {
      acao: "soft_delete_caso",
      entidade: "casos_previdenciarios",
      entidadeId: casoId,
      casoId,
      sucesso: false,
      detalhes: { motivo_erro: isNotFound ? "nao_encontrado" : "erro_rpc" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      code === "42501" ? 403 : isNotFound ? 404 : 400,
      isNotFound ? "NOT_FOUND" : "CASO_DELETE_FAILED",
      isNotFound
        ? "Caso nao encontrado ou ja excluido."
        : "Nao foi possivel excluir o caso.",
      meta.requestId
    );
  }

  return { ok: true };
}
