import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { mapColaboradorErrorResponse } from "@/modules/colaboradores/http-error";
import {
  updateColaboradorPapelSchema,
  uuidParamSchema,
} from "@/modules/colaboradores/schemas";
import { updateColaboradorPapel } from "@/modules/colaboradores/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOrigin(request)) {
    return jsonNoStore({ error: "Origem nao autorizada." }, 403);
  }

  const meta = extractRequestMeta(request);
  const { id } = await context.params;

  const idParsed = uuidParamSchema.safeParse(id);
  if (!idParsed.success) {
    return jsonNoStore({ error: "Identificador de colaborador invalido." }, 400);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Corpo da requisicao invalido." }, 400);
  }

  const bodyParsed = updateColaboradorPapelSchema.safeParse(body);
  if (!bodyParsed.success) {
    return jsonNoStore(
      { error: bodyParsed.error.issues[0]?.message ?? "Papel invalido." },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const colaborador = await updateColaboradorPapel(
      supabase,
      idParsed.data,
      bodyParsed.data,
      meta
    );
    return jsonNoStore({ colaborador }, 200);
  } catch (error) {
    return mapColaboradorErrorResponse(error, meta.requestId);
  }
}
