"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchJsonSafe } from "@/shared/fetch-json";
import { BrandLogo, Card } from "@/shared/ui/primitives";

export default function AuthCallbackPage() {
  const router = useRouter();
  const [statusText, setStatusText] = useState(
    "Validando seu link de acesso com segurança..."
  );

  useEffect(() => {
    let active = true;

    async function run() {
      const searchParams = new URLSearchParams(window.location.search);
      const hashRaw = window.location.hash.startsWith("#")
        ? window.location.hash.slice(1)
        : window.location.hash;
      const hashParams = new URLSearchParams(hashRaw);

      if (searchParams.get("error") || hashParams.get("error")) {
        router.replace("/login?erro=convite_invalido");
        return;
      }

      const tokenHash =
        searchParams.get("token_hash") || hashParams.get("token_hash");
      const type = searchParams.get("type") || hashParams.get("type");
      const code = searchParams.get("code") || hashParams.get("code");
      const accessToken = hashParams.get("access_token");
      const refreshToken = hashParams.get("refresh_token");

      if (!tokenHash && !code && !(accessToken && refreshToken)) {
        router.replace("/login?erro=convite_invalido");
        return;
      }

      const res = await fetchJsonSafe<{
        ok?: boolean;
        primeiro_acesso?: boolean;
      }>("/api/auth/callback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token_hash: tokenHash ?? undefined,
          type: type ?? undefined,
          code: code ?? undefined,
          access_token: accessToken ?? undefined,
          refresh_token: refreshToken ?? undefined,
        }),
      });

      if (!active) return;

      if (!res.ok) {
        router.replace("/login?erro=convite_invalido");
        return;
      }

      setStatusText("Acesso validado! Redirecionando para configuração da conta...");
      router.replace("/mfa?primeiro_acesso=1");
    }

    void run();

    return () => {
      active = false;
    };
  }, [router]);

  return (
    <div className="gp-themed flex min-h-screen items-center justify-center bg-[var(--surface-canvas)] p-6 text-[var(--text-primary)]">
      <Card className="w-full max-w-md space-y-4 p-8 text-center">
        <div className="flex justify-center">
          <BrandLogo />
        </div>
        <p className="text-sm font-medium text-[var(--text-primary)]">
          {statusText}
        </p>
        <p className="text-xs text-[var(--text-muted)]">
          Aguarde um instante enquanto preparamos sua sessão protegida.
        </p>
      </Card>
    </div>
  );
}
