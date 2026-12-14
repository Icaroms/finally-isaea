import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { createCargoSchema } from "@/modules/cargos/schemas";
import {
  createCargoEscritorio,
  listCargosEscritorio,
} from "@/modules/cargos/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

export async function GET(request: NextRequest) {
  const meta = extractRequestMeta(request);
  try {
    const supabase = await createSupabaseServerClient();
    const cargos = await listCargosEscritorio(supabase, meta);
    return jsonNoStore({ cargos }, 200);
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

  const parsed = createCargoSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      { error: parsed.error.issues[0]?.message ?? "Dados do cargo invalidos." },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const cargo = await createCargoEscritorio(supabase, parsed.data, meta);
    return jsonNoStore({ cargo }, 201);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
