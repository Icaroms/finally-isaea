import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import {
  createChatSchema,
  listChatQuerySchema,
} from "@/modules/chat/schemas";
import { createChatEntry, listChatByCaso } from "@/modules/chat/service";
import { uuidParamSchema } from "@/modules/colaboradores/schemas";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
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

  const parsedQuery = listChatQuerySchema.safeParse({
    limit: request.nextUrl.searchParams.get("limit") ?? undefined,
    offset: request.nextUrl.searchParams.get("offset") ?? undefined,
  });

  if (!parsedQuery.success) {
    return jsonNoStore(
      { error: parsedQuery.error.issues[0]?.message ?? "Parametros invalidos." },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const mensagens = await listChatByCaso(
      supabase,
      idParsed.data,
      parsedQuery.data,
      meta
    );
    return jsonNoStore({ mensagens }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}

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
    return jsonNoStore({ error: "Identificador de caso invalido." }, 400);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Corpo da requisicao invalido." }, 400);
  }

  const parsed = createChatSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      { error: parsed.error.issues[0]?.message ?? "Dados da mensagem invalidos." },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const mensagem = await createChatEntry(
      supabase,
      idParsed.data,
      parsed.data,
      meta
    );
    return jsonNoStore({ mensagem }, 201);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
