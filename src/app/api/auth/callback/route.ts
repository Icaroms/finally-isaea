import { type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { isSameOrigin, jsonNoStore } from "@/shared/http";

const ALLOWED_OTP_TYPES = [
  "invite",
  "signup",
  "recovery",
  "magiclink",
  "email_change",
  "email",
] as const;

const callbackSchema = z.object({
  token_hash: z.string().min(1).optional(),
  type: z.enum(ALLOWED_OTP_TYPES).optional(),
  code: z.string().min(1).optional(),
  access_token: z.string().min(1).optional(),
  refresh_token: z.string().min(1).optional(),
});

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return jsonNoStore({ error: "Origem nao autorizada." }, 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Corpo da requisicao invalido." }, 400);
  }

  const parsed = callbackSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore({ error: "Parametros de autenticacao invalidos." }, 400);
  }

  const { token_hash, type, code, access_token, refresh_token } = parsed.data;
  const supabase = await createSupabaseServerClient();

  if (token_hash && type) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash,
      type: type as EmailOtpType,
    });
    if (error) {
      return jsonNoStore({ error: "Link expirado ou invalido." }, 401);
    }
    return jsonNoStore({ ok: true, primeiro_acesso: true }, 200);
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return jsonNoStore({ error: "Codigo expirado ou invalido." }, 401);
    }
    return jsonNoStore({ ok: true, primeiro_acesso: true }, 200);
  }

  if (access_token && refresh_token) {
    const { error } = await supabase.auth.setSession({
      access_token,
      refresh_token,
    });
    if (error) {
      return jsonNoStore({ error: "Sessao de convite expirada ou invalida." }, 401);
    }
    return jsonNoStore({ ok: true, primeiro_acesso: true }, 200);
  }

  return jsonNoStore({ error: "Link de ativacao incompleto." }, 400);
}
