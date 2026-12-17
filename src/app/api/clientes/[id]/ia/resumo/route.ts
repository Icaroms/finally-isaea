import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { resumirHistoricoCliente } from "@/modules/ia/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

export const maxDuration = 60;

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
    return jsonNoStore({ error: "Identificador de cliente invalido." }, 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const resultado = await resumirHistoricoCliente(supabase, id, meta);
    return jsonNoStore(resultado, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
