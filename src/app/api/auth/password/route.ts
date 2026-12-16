import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { recordColaboradorAudit } from "@/modules/colaboradores/repository";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import {
  AppServiceError,
  mapAppErrorResponse,
  requireActiveColaborador,
} from "@/shared/service-error";

const passwordSchema = z.object({
  password: z
    .string()
    .min(8, "A senha deve ter pelo menos 8 caracteres.")
    .max(128, "A senha excede o limite permitido."),
});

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

  const parsed = passwordSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      {
        error:
          parsed.error.issues[0]?.message ??
          "Senha invalida. Use ao menos 8 caracteres.",
      },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const actor = await requireActiveColaborador(supabase, meta);

    const { error } = await supabase.auth.updateUser({
      password: parsed.data.password,
    });

    if (error) {
      await recordColaboradorAudit(supabase, {
        acao: "definir_senha_conta",
        entidade: "autenticacao",
        entidadeId: actor.id,
        sucesso: false,
        detalhes: { motivo: error.message },
        enderecoIp: meta.enderecoIp,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });

      throw new AppServiceError(
        400,
        "PASSWORD_UPDATE_FAILED",
        "Nao foi possivel atualizar a senha. Tente uma senha mais forte.",
        meta.requestId
      );
    }

    await recordColaboradorAudit(supabase, {
      acao: "definir_senha_conta",
      entidade: "autenticacao",
      entidadeId: actor.id,
      sucesso: true,
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return jsonNoStore({ ok: true }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
