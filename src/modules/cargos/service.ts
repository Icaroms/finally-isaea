import type { SupabaseClient } from "@supabase/supabase-js";
import { recordDomainAudit, tryRecordDomainAudit } from "@/shared/audit";
import type { RequestMeta } from "@/shared/http";
import {
  AppServiceError,
  requireActiveColaborador,
} from "@/shared/service-error";
import type {
  AssignColaboradorCargoInput,
  CreateCargoInput,
} from "@/modules/cargos/schemas";
import {
  insertCargoRecord,
  listAtendentesAtivosRpc,
  listCargosAtivosRecords,
  updateColaboradorCargoRecord,
  type AtendenteAtivoDTO,
  type CargoEscritorioDTO,
} from "@/modules/cargos/repository";

export async function listCargosEscritorio(
  supabase: SupabaseClient,
  meta: RequestMeta
): Promise<CargoEscritorioDTO[]> {
  await requireActiveColaborador(supabase, meta);

  const { data, error } = await listCargosAtivosRecords(supabase);
  if (error) {
    throw new AppServiceError(
      500,
      "CARGOS_LIST_FAILED",
      "Falha ao listar cargos do escritorio.",
      meta.requestId
    );
  }
  return data;
}

export async function listAtendentesAtivos(
  supabase: SupabaseClient,
  meta: RequestMeta
): Promise<AtendenteAtivoDTO[]> {
  await requireActiveColaborador(supabase, meta);

  const { data, error } = await listAtendentesAtivosRpc(supabase);
  if (error) {
    throw new AppServiceError(
      500,
      "ATENDENTES_LIST_FAILED",
      "Falha ao listar atendentes ativos.",
      meta.requestId
    );
  }
  return data;
}

export async function createCargoEscritorio(
  supabase: SupabaseClient,
  input: CreateCargoInput,
  meta: RequestMeta
): Promise<CargoEscritorioDTO> {
  const actor = await requireActiveColaborador(supabase, meta);
  if (actor.papel !== "admin") {
    await tryRecordDomainAudit(supabase, {
      acao: "criar_cargo_escritorio",
      entidade: "cargos_escritorio",
      sucesso: false,
      detalhes: { motivo_erro: "apenas_admin" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    throw new AppServiceError(
      403,
      "FORBIDDEN",
      "Apenas administradores podem cadastrar cargos do escritorio.",
      meta.requestId
    );
  }

  const { data, error, code } = await insertCargoRecord(supabase, {
    nome: input.nome,
    mesa_padrao: input.mesa_padrao ?? null,
    criado_por: actor.id,
  });

  if (error || !data) {
    const isDuplicate = code === "23505";
    throw new AppServiceError(
      isDuplicate ? 409 : 400,
      isDuplicate ? "CARGO_ALREADY_EXISTS" : "CARGO_CREATE_FAILED",
      isDuplicate
        ? "Ja existe um cargo ativo com este nome."
        : "Nao foi possivel cadastrar o cargo.",
      meta.requestId
    );
  }

  await recordDomainAudit(supabase, {
    acao: "criar_cargo_escritorio",
    entidade: "cargos_escritorio",
    entidadeId: data.id,
    sucesso: true,
    detalhes: { nome: data.nome, mesa_padrao: data.mesa_padrao },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return data;
}

export async function assignColaboradorCargo(
  supabase: SupabaseClient,
  colaboradorId: string,
  input: AssignColaboradorCargoInput,
  meta: RequestMeta
): Promise<{ ok: true }> {
  const actor = await requireActiveColaborador(supabase, meta);
  if (actor.papel !== "admin") {
    await tryRecordDomainAudit(supabase, {
      acao: "atribuir_cargo_colaborador",
      entidade: "colaboradores",
      entidadeId: colaboradorId,
      sucesso: false,
      detalhes: { motivo_erro: "apenas_admin" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    throw new AppServiceError(
      403,
      "FORBIDDEN",
      "Apenas administradores podem alterar o cargo operacional.",
      meta.requestId
    );
  }

  const { error } = await updateColaboradorCargoRecord(
    supabase,
    colaboradorId,
    input.cargo_funcao_id
  );

  if (error) {
    throw new AppServiceError(
      400,
      "CARGO_ASSIGN_FAILED",
      "Nao foi possivel atualizar o cargo do colaborador.",
      meta.requestId
    );
  }

  await recordDomainAudit(supabase, {
    acao: "atribuir_cargo_colaborador",
    entidade: "colaboradores",
    entidadeId: colaboradorId,
    sucesso: true,
    detalhes: { cargo_funcao_id: input.cargo_funcao_id },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return { ok: true };
}
