import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { createClienteSchema } from "@/modules/clientes/schemas";
import { createCliente, listClientes } from "@/modules/clientes/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

const listClientesQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export async function GET(request: NextRequest) {
  const meta = extractRequestMeta(request);
  const { searchParams } = new URL(request.url);
  const queryParsed = listClientesQuerySchema.safeParse({
    q: searchParams.get("q") || undefined,
    limit: searchParams.get("limit") || undefined,
    offset: searchParams.get("offset") || undefined,
  });

  if (!queryParsed.success) {
    return jsonNoStore({ error: "Parametros de busca invalidos." }, 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const clientes = await listClientes(supabase, meta, queryParsed.data);
    return jsonNoStore({ clientes }, 200);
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

  const parsed = createClienteSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      { error: parsed.error.issues[0]?.message ?? "Dados de cliente invalidos." },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const cliente = await createCliente(supabase, parsed.data, meta);
    return jsonNoStore({ cliente }, 201);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
