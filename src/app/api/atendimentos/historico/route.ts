import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { listHistoricoAtendimentosQuerySchema } from "@/modules/atendimentos/schemas";
import { listHistoricoAtendimentos } from "@/modules/atendimentos/service";
import { extractRequestMeta, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

export async function GET(request: NextRequest) {
  const meta = extractRequestMeta(request);
  const { searchParams } = new URL(request.url);

  const parsed = listHistoricoAtendimentosQuerySchema.safeParse({
    q: searchParams.get("q") || undefined,
    mesa: searchParams.get("mesa") || undefined,
    etapa: searchParams.get("etapa") || undefined,
    atendente_id: searchParams.get("atendente_id") || undefined,
    periodo: searchParams.get("periodo") || "7dias",
    limit: searchParams.get("limit") || undefined,
    offset: searchParams.get("offset") || undefined,
  });

  if (!parsed.success) {
    return jsonNoStore(
      {
        error:
          parsed.error.issues[0]?.message ??
          "Parametros de consulta do historico invalidos.",
      },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const result = await listHistoricoAtendimentos(supabase, parsed.data, meta);
    return jsonNoStore(result, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
