import type { SupabaseClient } from "@supabase/supabase-js";
import { recordDomainAudit, tryRecordDomainAudit } from "@/shared/audit";
import type { RequestMeta } from "@/shared/http";
import {
  AppServiceError,
  requireActiveColaborador,
} from "@/shared/service-error";
import type { CreateIndicadorInput } from "@/modules/indicadores/schemas";
import {
  insertIndicadorRecord,
  listIndicadoresAtivosRecords,
  type IndicadorDTO,
} from "@/modules/indicadores/repository";

export async function listIndicadores(
  supabase: SupabaseClient,
  meta: RequestMeta
): Promise<IndicadorDTO[]> {
  await requireActiveColaborador(supabase, meta);

  const { data, error } = await listIndicadoresAtivosRecords(supabase);
  if (error) {
    throw new AppServiceError(
      500,
      "INDICADORES_LIST_FAILED",
      "Falha ao listar indicadores.",
      meta.requestId
    );
  }

  return data;
}

export async function createIndicador(
  supabase: SupabaseClient,
  input: CreateIndicadorInput,
  meta: RequestMeta
): Promise<IndicadorDTO> {
  const actor = await requireActiveColaborador(supabase, meta);

  const { data, error, code } = await insertIndicadorRecord(supabase, {
    nome: input.nome,
    telefone: input.telefone ?? null,
    observacoes: input.observacoes ?? null,
    engajado: Boolean(input.engajado),
    criado_por: actor.id,
  });

  if (error || !data) {
    const isDuplicate = code === "23505";
    await tryRecordDomainAudit(supabase, {
      acao: "criar_indicador",
      entidade: "indicadores",
      sucesso: false,
      detalhes: {
        motivo: isDuplicate ? "indicador_duplicado" : "erro_insercao",
      },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      isDuplicate ? 409 : 400,
      isDuplicate ? "INDICADOR_ALREADY_EXISTS" : "INDICADOR_CREATE_FAILED",
      isDuplicate
        ? "Ja existe um indicador ativo cadastrado com este nome."
        : "Nao foi possivel cadastrar o indicador.",
      meta.requestId
    );
  }

  await recordDomainAudit(supabase, {
    acao: "criar_indicador",
    entidade: "indicadores",
    entidadeId: data.id,
    sucesso: true,
    detalhes: { nome: data.nome },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return data;
}
