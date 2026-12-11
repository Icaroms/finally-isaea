import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { uuidParamSchema } from "@/modules/colaboradores/schemas";
import { listDocumentosQuerySchema } from "@/modules/documentos/schemas";
import { listDocumentosByCaso } from "@/modules/documentos/service";
import { extractRequestMeta, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const meta = extractRequestMeta(request);
  const { id } = await context.params;
  const idParsed = uuidParamSchema.safeParse(id);
  if (!idParsed.success) {
    return jsonNoStore({ error: "Identificador de caso invalido." }, 400);
  }

  const parsedQuery = listDocumentosQuerySchema.safeParse({
    categoria: request.nextUrl.searchParams.get("categoria") || undefined,
    limit: request.nextUrl.searchParams.get("limit") ?? undefined,
    offset: request.nextUrl.searchParams.get("offset") ?? undefined,
  });

  if (!parsedQuery.success) {
    return jsonNoStore(
      { error: parsedQuery.error.issues[0]?.message ?? "Filtros invalidos." },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const documentos = await listDocumentosByCaso(
      supabase,
      idParsed.data,
      parsedQuery.data,
      meta
    );
    return jsonNoStore({ documentos }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
