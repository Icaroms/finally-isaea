import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { analisarDocumentoCliente } from "@/modules/ia/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

export const maxDuration = 60;

const uuidSchema = z.string().uuid();
const bodySchema = z
  .object({
    force: z.boolean().optional(),
  })
  .optional();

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
    return jsonNoStore({ error: "Identificador de documento invalido." }, 400);
  }

  let force = false;
  const rawText = await request.text();
  if (rawText.trim().length > 0) {
    try {
      const parsed = bodySchema.safeParse(JSON.parse(rawText));
      if (parsed.success && parsed.data?.force) {
        force = true;
      }
    } catch {
      return jsonNoStore({ error: "Corpo da requisicao invalido." }, 400);
    }
  }

  try {
    const supabase = await createSupabaseServerClient();
    const resultado = await analisarDocumentoCliente(supabase, id, meta, {
      force,
    });
    return jsonNoStore(resultado, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
