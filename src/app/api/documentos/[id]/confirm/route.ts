import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { uuidParamSchema } from "@/modules/colaboradores/schemas";
import { confirmDocumentUpload } from "@/modules/documentos/service";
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

  try {
    const supabase = await createSupabaseServerClient();
    const documento = await confirmDocumentUpload(supabase, idParsed.data, meta);
    return jsonNoStore({ documento }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
