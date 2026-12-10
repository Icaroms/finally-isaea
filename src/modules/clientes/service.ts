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
  SoftDeleteMotivoInput,
} from "@/modules/clientes/schemas";
import {
  insertClienteRecord,
  listClientesAtivosRecords,
  softDeleteClienteRpc,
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

export async function createCliente(
  supabase: SupabaseClient,
  input: CreateClienteInput,
  meta: RequestMeta
): Promise<ClientePublicDTO> {
  const actor = await requireActiveColaborador(supabase, meta);

  const { data, error, code } = await insertClienteRecord(supabase, {
    nome_completo: input.nome_completo,
    cpf: input.cpf,
    data_nascimento: input.data_nascimento ?? null,
    telefone: input.telefone ?? null,
    email: input.email ?? null,
    observacoes_gerais: input.observacoes_gerais ?? null,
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
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return data;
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
