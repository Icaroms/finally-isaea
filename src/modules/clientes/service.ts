import type { SupabaseClient } from "@supabase/supabase-js";
import { recordDomainAudit, tryRecordDomainAudit } from "@/shared/audit";
import { normalizeCpf } from "@/shared/cpf";
import type { RequestMeta } from "@/shared/http";
import {
  AppServiceError,
  requireActiveColaborador,
} from "@/shared/service-error";
import type {
  CreateClienteInput,
  ListCarteiraQuery,
  SoftDeleteMotivoInput,
  UpdateClienteInput,
} from "@/modules/clientes/schemas";
import {
  findClienteAtivoById,
  insertClienteRecord,
  listCarteiraClientesRpc,
  listClientesAtivosRecords,
  softDeleteClienteRpc,
  updateClienteRecord,
  type CarteiraClienteDTO,
  type ClientePublicDTO,
} from "@/modules/clientes/repository";

export async function listClientes(
  supabase: SupabaseClient,
  meta: RequestMeta,
  options: { q?: string; limit?: number; offset?: number } = {}
): Promise<ClientePublicDTO[]> {
  await requireActiveColaborador(supabase, meta);

  const { data, error } = await listClientesAtivosRecords(supabase, options);
  if (error) {
    throw new AppServiceError(
      500,
      "CLIENTES_LIST_FAILED",
      "Falha ao listar clientes.",
      meta.requestId
    );
  }

  const digits = normalizeCpf(options.q ?? "");
  if (digits.length === 11) {
    await tryRecordDomainAudit(supabase, {
      acao: "consultar_cliente_por_cpf",
      entidade: "clientes",
      entidadeId: data[0]?.id ?? null,
      clienteId: data[0]?.id ?? null,
      sucesso: true,
      detalhes: { encontrados: data.length },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  return data;
}

export async function listCarteiraClientes(
  supabase: SupabaseClient,
  meta: RequestMeta,
  options: ListCarteiraQuery = {}
): Promise<CarteiraClienteDTO[]> {
  await requireActiveColaborador(supabase, meta);

  const { data, error } = await listCarteiraClientesRpc(supabase, options);
  if (error) {
    throw new AppServiceError(
      500,
      "CARTEIRA_LIST_FAILED",
      "Falha ao listar carteira de clientes.",
      meta.requestId
    );
  }

  const digits = normalizeCpf(options.q ?? "");
  if (digits.length === 11) {
    await tryRecordDomainAudit(supabase, {
      acao: "consultar_cliente_por_cpf",
      entidade: "clientes",
      entidadeId: data[0]?.id ?? null,
      clienteId: data[0]?.id ?? null,
      sucesso: true,
      detalhes: { encontrados: data.length, origem: "carteira" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  return data;
}

export async function getClienteById(
  supabase: SupabaseClient,
  clienteId: string,
  meta: RequestMeta
): Promise<ClientePublicDTO> {
  await requireActiveColaborador(supabase, meta);

  const { data, error } = await findClienteAtivoById(supabase, clienteId);
  if (error || !data) {
    throw new AppServiceError(
      404,
      "CLIENTE_NOT_FOUND",
      "Cliente nao encontrado.",
      meta.requestId
    );
  }

  const possuiCid = Boolean(
    data.cid_principal || (data.cids_secundarios?.length ?? 0) > 0
  );
  if (possuiCid) {
    await tryRecordDomainAudit(supabase, {
      acao: "consultar_ficha_cliente",
      entidade: "clientes",
      entidadeId: data.id,
      clienteId: data.id,
      sucesso: true,
      detalhes: { possui_cid: true },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  return data;
}

export async function createCliente(
  supabase: SupabaseClient,
  input: CreateClienteInput,
  meta: RequestMeta
): Promise<ClientePublicDTO> {
  const actor = await requireActiveColaborador(supabase, meta);

  const cadStatus = input.cadunico_status ?? "nao_informado";
  const { data, error, code } = await insertClienteRecord(supabase, {
    nome_completo: input.nome_completo,
    cpf: input.cpf,
    data_nascimento: input.data_nascimento ?? null,
    telefone: input.telefone ?? null,
    telefone_tipo: input.telefone_tipo ?? "titular",
    telefone_acompanhante: input.telefone_acompanhante ?? null,
    nome_acompanhante: input.nome_acompanhante ?? null,
    vinculo_acompanhante: input.vinculo_acompanhante ?? null,
    telefones_adicionais: input.telefones_adicionais ?? [],
    email: input.email ?? null,
    observacoes_gerais: input.observacoes_gerais ?? null,
    cadunico_status: cadStatus,
    cadunico_ultima_atualizacao:
      cadStatus === "possui" ? (input.cadunico_ultima_atualizacao ?? null) : null,
    indicador_id: input.sem_indicador ? null : (input.indicador_id ?? null),
    indicador_avulso:
      input.sem_indicador || input.indicador_id
        ? null
        : (input.indicador_avulso ?? null),
    sem_indicador: Boolean(input.sem_indicador),
    cid_principal: input.cid_principal ?? null,
    cids_secundarios: input.cids_secundarios ?? [],
    beneficio_interesse: input.beneficio_interesse ?? null,
    beneficios_avaliados: input.beneficios_avaliados ?? [],
    possui_representante: Boolean(input.possui_representante),
    representante_tipo: input.possui_representante
      ? (input.representante_tipo ?? "representante_legal")
      : null,
    representante_nome: input.possui_representante
      ? (input.representante_nome ?? null)
      : null,
    representante_vinculo: input.possui_representante
      ? (input.representante_vinculo ?? null)
      : null,
    representante_cpf: input.possui_representante
      ? (input.representante_cpf ?? null)
      : null,
    govbr_situacao: input.govbr_situacao ?? "nao_informado",
    govbr_observacao: input.govbr_observacao ?? null,
    criado_por: actor.id,
  });

  if (error || !data) {
    const isDuplicateCpf = code === "23505";

    await tryRecordDomainAudit(supabase, {
      acao: "criar_cliente",
      entidade: "clientes",
      sucesso: false,
      detalhes: {
        motivo: isDuplicateCpf ? "cpf_duplicado" : "erro_insercao",
      },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      isDuplicateCpf ? 409 : 400,
      isDuplicateCpf ? "CPF_ALREADY_EXISTS" : "CLIENTE_CREATE_FAILED",
      isDuplicateCpf
        ? "Ja existe um cliente ativo cadastrado com este CPF."
        : "Nao foi possivel cadastrar o cliente.",
      meta.requestId
    );
  }

  await recordDomainAudit(supabase, {
    acao: "criar_cliente",
    entidade: "clientes",
    entidadeId: data.id,
    clienteId: data.id,
    sucesso: true,
    detalhes: {
      beneficio_interesse: data.beneficio_interesse ?? null,
      possui_cid: Boolean(data.cid_principal || (data.cids_secundarios?.length ?? 0) > 0),
    },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return data;
}

export async function updateCliente(
  supabase: SupabaseClient,
  clienteId: string,
  input: UpdateClienteInput,
  meta: RequestMeta
): Promise<ClientePublicDTO> {
  const actor = await requireActiveColaborador(supabase, meta);

  if (actor.papel === "estagiario") {
    await tryRecordDomainAudit(supabase, {
      acao: "atualizar_cliente",
      entidade: "clientes",
      entidadeId: clienteId,
      clienteId,
      sucesso: false,
      detalhes: { motivo_erro: "papel_sem_permissao" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      403,
      "FORBIDDEN",
      "Seu papel nao permite alterar a ficha cadastral do cliente.",
      meta.requestId
    );
  }

  const { data: existing, error: findError } = await findClienteAtivoById(
    supabase,
    clienteId
  );
  if (findError || !existing) {
    throw new AppServiceError(
      404,
      "CLIENTE_NOT_FOUND",
      "Cliente nao encontrado.",
      meta.requestId
    );
  }

  const patch: Record<string, unknown> = {};
  const fields: (keyof UpdateClienteInput)[] = [
    "nome_completo",
    "data_nascimento",
    "telefone",
    "telefone_tipo",
    "telefone_acompanhante",
    "nome_acompanhante",
    "vinculo_acompanhante",
    "telefones_adicionais",
    "email",
    "observacoes_gerais",
    "cadunico_status",
    "cadunico_ultima_atualizacao",
    "indicador_id",
    "indicador_avulso",
    "cid_principal",
    "cids_secundarios",
    "beneficio_interesse",
    "beneficios_avaliados",
    "possui_representante",
    "representante_tipo",
    "representante_nome",
    "representante_vinculo",
    "representante_cpf",
    "govbr_situacao",
    "govbr_observacao",
    "sem_indicador",
  ];

  for (const key of fields) {
    if (input[key] !== undefined) {
      patch[key] = input[key];
    }
  }

  if (patch.cadunico_status && patch.cadunico_status !== "possui") {
    patch.cadunico_ultima_atualizacao = null;
  }
  if (patch.sem_indicador === true) {
    patch.indicador_id = null;
    patch.indicador_avulso = null;
  } else if (patch.indicador_id) {
    patch.indicador_avulso = null;
    patch.sem_indicador = false;
  } else if (patch.indicador_avulso) {
    patch.indicador_id = null;
    patch.sem_indicador = false;
  }
  if (patch.possui_representante === false) {
    patch.representante_tipo = null;
    patch.representante_nome = null;
    patch.representante_vinculo = null;
    patch.representante_cpf = null;
  }

  if (input.contrato_assinado !== undefined) {
    patch.contrato_assinado = input.contrato_assinado;
    patch.contrato_assinado_em = input.contrato_assinado
      ? (existing.contrato_assinado_em ?? new Date().toISOString())
      : null;
  }
  if (input.procuracao_assinada !== undefined) {
    patch.procuracao_assinada = input.procuracao_assinada;
    patch.procuracao_assinada_em = input.procuracao_assinada
      ? (existing.procuracao_assinada_em ?? new Date().toISOString())
      : null;
  }

  if (Object.keys(patch).length === 0) {
    return existing;
  }

  const { data: updated, error: updateError } = await updateClienteRecord(
    supabase,
    clienteId,
    patch
  );

  if (updateError || !updated) {
    await tryRecordDomainAudit(supabase, {
      acao: "atualizar_cliente",
      entidade: "clientes",
      entidadeId: clienteId,
      clienteId,
      sucesso: false,
      detalhes: { campos: Object.keys(patch) },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      400,
      "CLIENTE_UPDATE_FAILED",
      "Nao foi possivel atualizar os dados do cliente.",
      meta.requestId
    );
  }

  const prevCidsSec = [...(existing.cids_secundarios ?? [])].sort().join(",");
  const nextCidsSec = [...(updated.cids_secundarios ?? [])].sort().join(",");
  const cidAlterado =
    (existing.cid_principal ?? null) !== (updated.cid_principal ?? null) ||
    prevCidsSec !== nextCidsSec;

  await recordDomainAudit(supabase, {
    acao: "atualizar_cliente",
    entidade: "clientes",
    entidadeId: updated.id,
    clienteId: updated.id,
    sucesso: true,
    detalhes: {
      campos: Object.keys(patch),
      cid_alterado: cidAlterado,
    },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return updated;
}

export async function softDeleteCliente(
  supabase: SupabaseClient,
  clienteId: string,
  input: SoftDeleteMotivoInput,
  meta: RequestMeta
): Promise<{ ok: true }> {
  const actor = await requireActiveColaborador(supabase, meta);

  if (actor.papel !== "admin" && actor.papel !== "advogado") {
    await tryRecordDomainAudit(supabase, {
      acao: "soft_delete_cliente",
      entidade: "clientes",
      entidadeId: clienteId,
      clienteId,
      sucesso: false,
      detalhes: { motivo_erro: "papel_sem_permissao" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      403,
      "FORBIDDEN",
      "Apenas admin ou advogado podem excluir clientes.",
      meta.requestId
    );
  }

  const { error, code } = await softDeleteClienteRpc(
    supabase,
    clienteId,
    input.motivo
  );

  if (error) {
    const isNotFound = code === "P0002";

    await tryRecordDomainAudit(supabase, {
      acao: "soft_delete_cliente",
      entidade: "clientes",
      entidadeId: clienteId,
      clienteId,
      sucesso: false,
      detalhes: { motivo_erro: isNotFound ? "nao_encontrado" : "erro_rpc" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      code === "42501" ? 403 : isNotFound ? 404 : 400,
      isNotFound ? "NOT_FOUND" : "CLIENTE_DELETE_FAILED",
      isNotFound
        ? "Cliente nao encontrado ou ja excluido."
        : "Nao foi possivel excluir o cliente.",
      meta.requestId
    );
  }

  return { ok: true };
}
