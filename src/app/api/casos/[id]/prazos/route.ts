import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { uuidParamSchema } from "@/modules/colaboradores/schemas";
import { createPrazoSchema } from "@/modules/prazos/schemas";
import { createPrazo, listPrazosByCaso } from "@/modules/prazos/service";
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

  try {
    const supabase = await createSupabaseServerClient();
    const prazos = await listPrazosByCaso(supabase, idParsed.data, meta);
    return jsonNoStore({ prazos }, 200);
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

  const parsed = createPrazoSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      { error: parsed.error.issues[0]?.message ?? "Dados do prazo invalidos." },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const prazo = await createPrazo(supabase, idParsed.data, parsed.data, meta);
    return jsonNoStore({ prazo }, 201);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
