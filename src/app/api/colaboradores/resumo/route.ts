import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { listColaboradoresResumoRpc } from "@/modules/casos/repository";
import { extractRequestMeta, jsonNoStore } from "@/shared/http";
import {
  AppServiceError,
  mapAppErrorResponse,
  requireActiveColaborador,
} from "@/shared/service-error";

export async function GET(request: NextRequest) {
  const meta = extractRequestMeta(request);
  try {
    const supabase = await createSupabaseServerClient();
    await requireActiveColaborador(supabase, meta);

    const { data, error } = await listColaboradoresResumoRpc(supabase);
    if (error) {
      throw new AppServiceError(
        500,
        "RESUMO_FAILED",
        "Falha ao listar colaboradores ativos.",
        meta.requestId
      );
    }

    return jsonNoStore({ colaboradores: data }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
