import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { puxarAtendimentoComercial } from "@/modules/atendimentos/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

const uuidSchema = z.string().uuid();
const puxarBodySchema = z
  .object({
    atendente_id: z.string().uuid().nullable().optional(),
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
    return jsonNoStore({ error: "Identificador de atendimento invalido." }, 400);
  }

  let atendenteId: string | null = null;
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      const raw = await request.json();
      const parsed = puxarBodySchema.safeParse(raw);
      if (!parsed.success) {
        return jsonNoStore({ error: "Atendente selecionado invalido." }, 400);
      }
      atendenteId = parsed.data?.atendente_id ?? null;
    } catch {
      return jsonNoStore({ error: "Corpo da requisicao invalido." }, 400);
    }
  }

  try {
    const supabase = await createSupabaseServerClient();
    const atendimento = await puxarAtendimentoComercial(
      supabase,
      id,
      meta,
      atendenteId
    );
    return jsonNoStore({ atendimento }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
