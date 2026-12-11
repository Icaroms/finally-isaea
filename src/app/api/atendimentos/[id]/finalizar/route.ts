import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { finalizarAtendimentoSchema } from "@/modules/atendimentos/schemas";
import { finalizarAtendimentoComercial } from "@/modules/atendimentos/service";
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

  let body: unknown = {};
  try {
    const text = await request.text();
    body = text.trim() ? JSON.parse(text) : {};
  } catch {
    return jsonNoStore({ error: "Corpo da requisicao invalido." }, 400);
  }

  const parsed = finalizarAtendimentoSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      {
        error:
          parsed.error.issues[0]?.message ??
          "Dados para finalizar atendimento invalidos.",
      },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const resultado = await finalizarAtendimentoComercial(
      supabase,
      id,
      parsed.data,
      meta
    );
    return jsonNoStore({ resultado }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
