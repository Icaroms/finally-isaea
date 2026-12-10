import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (!code) {
    return NextResponse.redirect(`${origin}/login?erro=convite_invalido`);
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return NextResponse.redirect(`${origin}/login?erro=convite_invalido`);
  }

  return NextResponse.redirect(`${origin}/mfa`);
}
