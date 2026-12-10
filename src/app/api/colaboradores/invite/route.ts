import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { mapColaboradorErrorResponse } from "@/modules/colaboradores/http-error";
import { inviteColaboradorSchema } from "@/modules/colaboradores/schemas";
import { inviteColaborador } from "@/modules/colaboradores/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";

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

  const parsed = inviteColaboradorSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      { error: parsed.error.issues[0]?.message ?? "Dados de convite invalidos." },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const colaborador = await inviteColaborador(supabase, parsed.data, meta);
    return jsonNoStore({ colaborador }, 201);
  } catch (error) {
    return mapColaboradorErrorResponse(error, meta.requestId);
  }
}
