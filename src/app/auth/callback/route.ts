import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/infra/supabase/server";

const ALLOWED_OTP_TYPES: readonly EmailOtpType[] = [
  "invite",
  "signup",
  "recovery",
  "magiclink",
  "email_change",
  "email",
];

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const rawType = searchParams.get("type");

  const supabase = await createSupabaseServerClient();

  if (tokenHash && rawType && ALLOWED_OTP_TYPES.includes(rawType as EmailOtpType)) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: rawType as EmailOtpType,
    });

    if (error) {
      return NextResponse.redirect(`${origin}/login?erro=convite_invalido`);
    }

    const isOnboarding =
      rawType === "invite" || rawType === "magiclink" || rawType === "recovery";
    return NextResponse.redirect(
      `${origin}/mfa${isOnboarding ? "?primeiro_acesso=1" : ""}`
    );
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      return NextResponse.redirect(`${origin}/login?erro=convite_invalido`);
    }

    const isOnboarding =
      rawType === "invite" || rawType === "magiclink" || rawType === "recovery";
    return NextResponse.redirect(
      `${origin}/mfa${isOnboarding ? "?primeiro_acesso=1" : ""}`
    );
  }

  return NextResponse.redirect(`${origin}/login?erro=convite_invalido`);
}
