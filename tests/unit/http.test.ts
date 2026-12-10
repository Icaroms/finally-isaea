import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { extractRequestMeta, isSameOrigin } from "@/shared/http";

function withEnv(fn: () => void) {
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const prevApp = process.env.NEXT_PUBLIC_APP_URL;

  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";

  try {
    fn();
  } finally {
    if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    if (prevKey === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = prevKey;
    if (prevApp === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = prevApp;
  }
}

describe("http security helpers", () => {
  it("bloqueia isSameOrigin quando Origin e Referer estao ausentes", () => {
    withEnv(() => {
      const req = new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { host: "localhost:3000" },
      });
      expect(isSameOrigin(req)).toBe(false);
    });
  });

  it("bloqueia isSameOrigin quando Origin pertence a outro dominio", () => {
    withEnv(() => {
      const req = new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "https://atacante.exemplo",
        },
      });
      expect(isSameOrigin(req)).toBe(false);
    });
  });

  it("permite isSameOrigin para Origin valido ou Referer same-origin", () => {
    withEnv(() => {
      const withOrigin = new NextRequest(
        "http://localhost:3000/api/auth/login",
        {
          method: "POST",
          headers: {
            host: "localhost:3000",
            origin: "http://localhost:3000",
          },
        }
      );
      expect(isSameOrigin(withOrigin)).toBe(true);

      const withReferer = new NextRequest(
        "http://localhost:3000/api/auth/login",
        {
          method: "POST",
          headers: {
            host: "localhost:3000",
            "sec-fetch-site": "same-origin",
            referer: "http://localhost:3000/login",
          },
        }
      );
      expect(isSameOrigin(withReferer)).toBe(true);
    });
  });

  it("valida formato de IP e descarta header invalido em extractRequestMeta", () => {
    const valid = new NextRequest("http://localhost:3000/api/me", {
      headers: { "x-forwarded-for": "189.10.20.30, 10.0.0.1" },
    });
    expect(extractRequestMeta(valid).enderecoIp).toBe("189.10.20.30");

    const invalid = new NextRequest("http://localhost:3000/api/me", {
      headers: { "x-forwarded-for": "ip-forjado-invalido" },
    });
    expect(extractRequestMeta(invalid).enderecoIp).toBeNull();
  });
});
