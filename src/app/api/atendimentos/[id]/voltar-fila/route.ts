import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { devolverAtendimentoParaFila } from "@/modules/atendimentos/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

const uuidSchema = z.string().uuid();

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOrigin(request)) {
    return jsonNoStore({ error: "Origem nao autorizada." }, 403);
  }

  const meta = extractRequestMeta(request);
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return jsonNoStore({ error: "Identificador de atendimento invalido." }, 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const atendimento = await devolverAtendimentoParaFila(supabase, id, meta);
    return jsonNoStore({ atendimento }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
