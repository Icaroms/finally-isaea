import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { listColaboradoresResumoRpc } from "@/modules/casos/repository";
import { extractRequestMeta, jsonNoStore } from "@/shared/http";
import {
  AppServiceError,
  mapAppErrorResponse,
  requireActiveColaborador,
} from "@/shared/service-error";

const uuidSchema = z.string().uuid();

export interface ClienteAtendimentoHistoricoDTO {
  id: string;
  mesa_destino: string;
  status: string;
  beneficio_foco: string | null;
  beneficios_avaliados: string[];
  observacao_recepcao: string | null;
  resumo_atendimento: string | null;
  motivo_cancelamento: string | null;
  chegou_em: string;
  iniciou_atendimento_em: string | null;
  finalizou_atendimento_em: string | null;
  atendente_nome: string | null;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const meta = extractRequestMeta(request);
  const { id } = await context.params;

  if (!uuidSchema.safeParse(id).success) {
    return jsonNoStore({ error: "Identificador de cliente invalido." }, 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    await requireActiveColaborador(supabase, meta);

    const [{ data: rows, error }, { data: colabs }] = await Promise.all([
      supabase
        .from("atendimentos_recepcao")
        .select(
          "id, mesa_destino, status, beneficio_foco, beneficios_avaliados, observacao_recepcao, resumo_atendimento, motivo_cancelamento, chegou_em, iniciou_atendimento_em, finalizou_atendimento_em, atendente_id"
        )
        .eq("cliente_id", id)
        .is("excluido_em", null)
        .order("chegou_em", { ascending: false })
        .limit(50),
      listColaboradoresResumoRpc(supabase),
    ]);

    if (error) {
      throw new AppServiceError(
        500,
        "ATENDIMENTOS_HISTORY_FAILED",
        "Falha ao carregar historico de visitas do cliente.",
        meta.requestId
      );
    }

    const colabMap = new Map<string, string>();
    for (const c of colabs) {
      colabMap.set(c.id, c.nome_completo);
    }

    const atendimentos: ClienteAtendimentoHistoricoDTO[] = (rows ?? []).map(
      (r) => ({
        id: r.id as string,
        mesa_destino: r.mesa_destino as string,
        status: r.status as string,
        beneficio_foco: (r.beneficio_foco as string | null) ?? null,
        beneficios_avaliados: Array.isArray(r.beneficios_avaliados)
          ? (r.beneficios_avaliados as string[])
          : [],
        observacao_recepcao: (r.observacao_recepcao as string | null) ?? null,
        resumo_atendimento: (r.resumo_atendimento as string | null) ?? null,
        motivo_cancelamento: (r.motivo_cancelamento as string | null) ?? null,
        chegou_em: r.chegou_em as string,
        iniciou_atendimento_em:
          (r.iniciou_atendimento_em as string | null) ?? null,
        finalizou_atendimento_em:
          (r.finalizou_atendimento_em as string | null) ?? null,
        atendente_nome: r.atendente_id
          ? (colabMap.get(r.atendente_id as string) ?? null)
          : null,
      })
    );

    return jsonNoStore({ atendimentos }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
