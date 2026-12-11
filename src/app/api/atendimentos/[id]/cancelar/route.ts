import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { cancelarAtendimentoSchema } from "@/modules/atendimentos/schemas";
import { cancelarAtendimentoRecepcao } from "@/modules/atendimentos/service";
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Corpo da requisicao invalido." }, 400);
  }

  const parsed = cancelarAtendimentoSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      {
        error:
          parsed.error.issues[0]?.message ?? "Motivo de cancelamento invalido.",
      },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const result = await cancelarAtendimentoRecepcao(
      supabase,
      id,
      parsed.data,
      meta
    );
    return jsonNoStore(result, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
