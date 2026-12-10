import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { requireActiveColaboradorSession } from "@/modules/colaboradores/mfa-guard";
import { extractRequestMeta, jsonNoStore } from "@/shared/http";

export async function GET(request: NextRequest) {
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
      { error: "Falha ao consultar status MFA.", request_id: meta.requestId },
      500
    );
  }

  const verifiedTotpFactors = (factorsResult.data?.totp ?? [])
    .filter((factor) => factor.status === "verified")
    .map((factor) => ({
      id: factor.id,
      friendly_name: factor.friendly_name ?? "Autenticador",
      status: factor.status,
    }));

  return jsonNoStore(
    {
      currentLevel: aalResult.data?.currentLevel ?? null,
      nextLevel: aalResult.data?.nextLevel ?? null,
      factors: verifiedTotpFactors,
    },
    200
  );
}
