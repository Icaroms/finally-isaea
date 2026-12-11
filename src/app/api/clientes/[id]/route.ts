import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { updateClienteSchema } from "@/modules/clientes/schemas";
import { getClienteById, updateCliente } from "@/modules/clientes/service";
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

  try {
    const supabase = await createSupabaseServerClient();
    const cliente = await getClienteById(supabase, id, meta);
    return jsonNoStore({ cliente }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}

export async function PATCH(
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

  const parsed = updateClienteSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      {
        error:
          parsed.error.issues[0]?.message ?? "Dados de atualizacao invalidos.",
      },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const cliente = await updateCliente(supabase, id, parsed.data, meta);
    return jsonNoStore({ cliente }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
