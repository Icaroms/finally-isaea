import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { requireActiveColaboradorSession } from "@/modules/colaboradores/mfa-guard";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return jsonNoStore({ error: "Origem nao autorizada." }, 403);
  }

  const meta = extractRequestMeta(request);
  const supabase = await createSupabaseServerClient();

  const guard = await requireActiveColaboradorSession(supabase, meta);
  if (!guard.ok) {
    return guard.response;
  }

  const [aalResult, factorsResult] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);

  if (aalResult.error || factorsResult.error) {
    return jsonNoStore(
      { error: "Falha ao consultar fatores MFA.", request_id: meta.requestId },
      500
    );
  }

  const verifiedFactors = (factorsResult.data?.totp ?? []).filter(
    (factor) => factor.status === "verified"
  );

  if (
    verifiedFactors.length > 0 &&
    aalResult.data?.currentLevel !== "aal2"
  ) {
    return jsonNoStore(
      {
        error:
          "Ja existe um fator MFA ativo. Valide o codigo atual (aal2) antes de cadastrar novo dispositivo.",
        code: "MFA_REQUIRED",
        request_id: meta.requestId,
      },
      403
    );
  }

  const unverified = (factorsResult.data?.all ?? []).filter(
    (factor) => factor.status === "unverified"
  );
  for (const stale of unverified) {
    const { error: unenrollError } = await supabase.auth.mfa.unenroll({
      factorId: stale.id,
    });
    if (unenrollError) {
      return jsonNoStore(
        {
          error: "Falha ao limpar configuracao MFA pendente.",
          request_id: meta.requestId,
        },
        500
      );
    }
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: `Autenticador Corporativo ${Date.now()}`,
  });

  if (error || !data) {
    return jsonNoStore(
      {
        error: "Nao foi possivel iniciar configuracao MFA.",
        request_id: meta.requestId,
      },
      400
    );
  }

  return jsonNoStore(
    {
      factorId: data.id,
      qrCode: data.totp.qr_code,
      secret: data.totp.secret,
    },
    200
  );
}
