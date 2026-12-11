import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import {
  createAtendimentoSchema,
  listAtendimentosQuerySchema,
} from "@/modules/atendimentos/schemas";
import {
  createAtendimentoRecepcao,
  listAtendimentosDia,
} from "@/modules/atendimentos/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

export async function GET(request: NextRequest) {
  const meta = extractRequestMeta(request);
  const { searchParams } = new URL(request.url);
  const parsed = listAtendimentosQuerySchema.safeParse({
    data: searchParams.get("data") || undefined,
    mesa: searchParams.get("mesa") || undefined,
  });

  if (!parsed.success) {
    return jsonNoStore({ error: "Parametros de consulta invalidos." }, 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const result = await listAtendimentosDia(supabase, parsed.data, meta);
    return jsonNoStore(result, 200);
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

  const parsed = createAtendimentoSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      {
        error:
          parsed.error.issues[0]?.message ?? "Dados de atendimento invalidos.",
      },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const atendimento = await createAtendimentoRecepcao(
      supabase,
      parsed.data,
      meta
    );
    return jsonNoStore({ atendimento }, 201);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
