import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { uuidParamSchema } from "@/modules/colaboradores/schemas";
import { documentAccessSchema } from "@/modules/documentos/schemas";
import { issueDocumentAccessUrl } from "@/modules/documentos/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

export async function POST(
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
    return jsonNoStore({ error: "Identificador de documento invalido." }, 400);
  }

  let rawBody: unknown = {};
  const text = await request.text();
  if (text.trim().length > 0) {
    try {
      rawBody = JSON.parse(text);
    } catch {
      return jsonNoStore({ error: "Corpo da requisicao invalido." }, 400);
    }
  }

  const parsed = documentAccessSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonNoStore(
      { error: parsed.error.issues[0]?.message ?? "Parametros invalidos." },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const access = await issueDocumentAccessUrl(
      supabase,
      idParsed.data,
      parsed.data,
      meta
    );
    return jsonNoStore(access, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
