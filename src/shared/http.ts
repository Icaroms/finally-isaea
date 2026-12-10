import { isIP } from "node:net";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicSupabaseEnv } from "@/infra/env";

export interface RequestMeta {
  requestId: string;
  userAgent: string | null;
  enderecoIp: string | null;
}

function getAllowedOrigins(request: NextRequest): Set<string> {
  const allowed = new Set<string>();

  try {
    allowed.add(new URL(getPublicSupabaseEnv().appUrl).origin);
  } catch {
    // Fallback abaixo usa host da requisicao quando appUrl nao estiver parseavel
  }

  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto") ?? (process.env.NODE_ENV === "production" ? "https" : "http");
  if (host) {
    allowed.add(`${proto}://${host}`);
    if (process.env.NODE_ENV !== "production") {
      allowed.add(`http://${host}`);
      allowed.add(`https://${host}`);
    }
  }

  return allowed;
}

export function isSameOrigin(request: NextRequest): boolean {
  const allowedOrigins = getAllowedOrigins(request);
  const origin = request.headers.get("origin");

  if (origin) {
    try {
      return allowedOrigins.has(new URL(origin).origin);
    } catch {
      return false;
    }
  }

  const secFetchSite = request.headers.get("sec-fetch-site");
  const referer = request.headers.get("referer");
  if (secFetchSite === "same-origin" && referer) {
    try {
      return allowedOrigins.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }

  return false;
}

export function extractRequestMeta(request: NextRequest): RequestMeta {
  const realIp = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip");
  const forwardedFor = request.headers.get("x-forwarded-for");
  const candidate =
    realIp?.trim() ?? forwardedFor?.split(",")[0]?.trim() ?? null;

  const enderecoIp = candidate && isIP(candidate) !== 0 ? candidate : null;

  return {
    requestId: crypto.randomUUID(),
    userAgent: request.headers.get("user-agent"),
    enderecoIp,
  };
}

export function jsonNoStore<T>(data: T, status = 200): NextResponse<T> {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}
