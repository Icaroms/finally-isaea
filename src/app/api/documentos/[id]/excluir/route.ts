import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { softDeleteMotivoSchema } from "@/modules/clientes/schemas";
import { uuidParamSchema } from "@/modules/colaboradores/schemas";
import { softDeleteDocumento } from "@/modules/documentos/service";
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Corpo da requisicao invalido." }, 400);
  }

  const parsed = softDeleteMotivoSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      { error: parsed.error.issues[0]?.message ?? "Motivo obrigatorio." },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const result = await softDeleteDocumento(
      supabase,
      idParsed.data,
      parsed.data,
      meta
    );
    return jsonNoStore(result, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
