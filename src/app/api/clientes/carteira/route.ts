import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { listCarteiraQuerySchema } from "@/modules/clientes/schemas";
import { listCarteiraClientes } from "@/modules/clientes/service";
import { extractRequestMeta, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

export async function GET(request: NextRequest) {
  const meta = extractRequestMeta(request);
  const { searchParams } = new URL(request.url);
  const parsed = listCarteiraQuerySchema.safeParse({
    q: searchParams.get("q") || undefined,
    beneficio: searchParams.get("beneficio") || undefined,
    limit: searchParams.get("limit") || undefined,
    offset: searchParams.get("offset") || undefined,
  });

  if (!parsed.success) {
    return jsonNoStore({ error: "Parametros de busca invalidos." }, 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const clientes = await listCarteiraClientes(supabase, meta, parsed.data);
    return jsonNoStore({ clientes }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
