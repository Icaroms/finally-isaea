import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import {
  createCasoSchema,
  listCasosFilterSchema,
} from "@/modules/casos/schemas";
import { createCaso, listCasos } from "@/modules/casos/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

export async function GET(request: NextRequest) {
  const meta = extractRequestMeta(request);
  const { searchParams } = new URL(request.url);

  const filterParsed = listCasosFilterSchema.safeParse({
    q: searchParams.get("q") || undefined,
    status: searchParams.get("status") || undefined,
    filtro: searchParams.get("filtro") || undefined,
    limit: searchParams.get("limit") || undefined,
    offset: searchParams.get("offset") || undefined,
  });

  if (!filterParsed.success) {
    return jsonNoStore({ error: "Filtros de busca invalidos." }, 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const casos = await listCasos(supabase, filterParsed.data, meta);
    return jsonNoStore({ casos }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}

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

  const parsed = createCasoSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      { error: parsed.error.issues[0]?.message ?? "Dados do caso invalidos." },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const caso = await createCaso(supabase, parsed.data, meta);
    return jsonNoStore({ caso }, 201);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
