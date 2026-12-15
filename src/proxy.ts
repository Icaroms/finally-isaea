import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { getPublicSupabaseEnv } from "@/infra/env";

const PROTECTED_UI_PATHS = ["/clientes", "/casos", "/equipe", "/mfa"];

function buildCsp(supabaseOrigin: string): string {
  const isProd = process.env.NODE_ENV === "production";
  const scriptSrc = isProd
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";
  const connectSrc = isProd
    ? `connect-src 'self' ${supabaseOrigin}`
    : `connect-src 'self' ${supabaseOrigin} ws: wss:`;

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data: ${supabaseOrigin}`,
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    connectSrc,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function applySecurityHeaders(response: NextResponse, supabaseOrigin: string) {
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Content-Security-Policy",
    buildCsp(supabaseOrigin)
  );
  return response;
}

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const { supabaseUrl, supabaseKey } = getPublicSupabaseEnv();
  const supabaseOrigin = new URL(supabaseUrl).origin;

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );

        response = NextResponse.next({
          request,
        });

        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, {
            ...options,
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
            path: "/",
            maxAge: value ? (options?.maxAge ?? 60 * 60 * 24 * 7) : 0,
          })
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isProtectedPath = PROTECTED_UI_PATHS.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

  if (isProtectedPath && !user) {
    const redirectUrl = new URL("/login", request.url);
    return applySecurityHeaders(
      NextResponse.redirect(redirectUrl),
      supabaseOrigin
    );
  }

  if (pathname === "/login" && user) {
    const redirectUrl = new URL("/clientes", request.url);
    return applySecurityHeaders(
      NextResponse.redirect(redirectUrl),
      supabaseOrigin
    );
  }

  return applySecurityHeaders(response, supabaseOrigin);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
