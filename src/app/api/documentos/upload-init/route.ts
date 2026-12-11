import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { uploadInitSchema } from "@/modules/documentos/schemas";
import { initDocumentUpload } from "@/modules/documentos/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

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

  const parsed = uploadInitSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      { error: parsed.error.issues[0]?.message ?? "Dados do documento invalidos." },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const result = await initDocumentUpload(supabase, parsed.data, meta);
    return jsonNoStore(result, 201);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
