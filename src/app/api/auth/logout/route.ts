import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "Origem nao autorizada." },
      { status: 403, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();

  return NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "private, no-store" } }
  );
}
