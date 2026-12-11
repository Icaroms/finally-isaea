import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { createIndicadorSchema } from "@/modules/indicadores/schemas";
import { createIndicador, listIndicadores } from "@/modules/indicadores/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

export async function GET(request: NextRequest) {
  const meta = extractRequestMeta(request);
  try {
    const supabase = await createSupabaseServerClient();
    const indicadores = await listIndicadores(supabase, meta);
    return jsonNoStore({ indicadores }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return jsonNoStore({ error: "Origem nao autorizada." }, 403);
  }

  const meta = extractRequestMeta(request);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Corpo da requisicao invalido." }, 400);
  }

  const parsed = createIndicadorSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      {
        error:
          parsed.error.issues[0]?.message ?? "Dados do indicador invalidos.",
      },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const indicador = await createIndicador(supabase, parsed.data, meta);
    return jsonNoStore({ indicador }, 201);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
