import { type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getPublicSupabaseEnv } from "@/infra/env";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { checkRateLimit } from "@/shared/rate-limit";

const forgotSchema = z.object({
  email: z.string().trim().email("Informe um e-mail valido."),
});

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return jsonNoStore({ error: "Origem nao autorizada." }, 403);
  }

  const meta = extractRequestMeta(request);
  const rate = checkRateLimit(
    `forgot_password:${meta.enderecoIp ?? "unknown"}`,
    5,
    300_000
  );
  if (!rate.allowed) {
    return jsonNoStore(
      {
        error: `Muitas solicitacoes. Aguarde ${rate.retryAfterSeconds}s antes de tentar novamente.`,
      },
      429
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Corpo da requisicao invalido." }, 400);
  }

  const parsed = forgotSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      { error: parsed.error.issues[0]?.message ?? "E-mail invalido." },
      400
    );
  }

  const { appUrl, supabaseUrl, supabaseKey } = getPublicSupabaseEnv();
  const redirectTo = `${appUrl.replace(/\/+$/, "")}/auth/callback`;
  const statelessAuth = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  await statelessAuth.auth.resetPasswordForEmail(
    parsed.data.email.toLowerCase(),
    { redirectTo }
  );

  // Resposta generica para nao vazar quais e-mails estao cadastrados
  return jsonNoStore(
    {
      ok: true,
      message:
        "Se este e-mail estiver cadastrado como colaborador ativo, enviamos um link para definir ou redefinir sua senha.",
    },
    200
  );
}
