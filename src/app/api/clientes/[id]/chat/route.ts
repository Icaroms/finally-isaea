import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import {
  createChatSchema,
  listChatQuerySchema,
} from "@/modules/chat/schemas";
import {
  createChatEntryForCliente,
  listChatByCliente,
} from "@/modules/chat/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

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

  const { searchParams } = new URL(request.url);
  const parsed = listChatQuerySchema.safeParse({
    limit: searchParams.get("limit") || undefined,
    offset: searchParams.get("offset") || undefined,
  });

  if (!parsed.success) {
    return jsonNoStore({ error: "Parametros de paginacao invalidos." }, 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const mensagens = await listChatByCliente(supabase, id, parsed.data, meta);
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
  if (!uuidSchema.safeParse(id).success) {
    return jsonNoStore({ error: "Identificador de cliente invalido." }, 400);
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
      {
        error:
          parsed.error.issues[0]?.message ?? "Dados da mensagem invalidos.",
      },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const mensagem = await createChatEntryForCliente(
      supabase,
      id,
      parsed.data,
      meta
    );
    return jsonNoStore({ mensagem }, 201);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
