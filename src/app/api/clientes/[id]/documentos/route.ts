import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { listDocumentosOperacionaisRpc } from "@/modules/documentos/repository";
import { extractRequestMeta, jsonNoStore } from "@/shared/http";
import {
  AppServiceError,
  mapAppErrorResponse,
  requireActiveColaborador,
} from "@/shared/service-error";

const uuidSchema = z.string().uuid();

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const meta = extractRequestMeta(request);
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return jsonNoStore({ error: "Identificador de cliente invalido." }, 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    await requireActiveColaborador(supabase, meta);

    const { data, error } = await listDocumentosOperacionaisRpc(
      supabase,
      id,
      null,
      undefined,
      100,
      0
    );

    if (error) {
      throw new AppServiceError(
        500,
        "CLIENT_DOCS_LIST_FAILED",
        "Falha ao listar arquivos do cliente.",
        meta.requestId
      );
    }

    return jsonNoStore({ documentos: data }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
