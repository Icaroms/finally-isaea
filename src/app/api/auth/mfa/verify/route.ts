import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { requireActiveColaboradorSession } from "@/modules/colaboradores/mfa-guard";
import { recordColaboradorAudit } from "@/modules/colaboradores/repository";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { checkRateLimit } from "@/shared/rate-limit";

const verifySchema = z.object({
  factorId: z.string().uuid("Identificador de fator MFA invalido."),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Informe o codigo TOTP de 6 digitos."),
});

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

  const rate = checkRateLimit(
    `mfa_verify:${guard.colaborador.id}`,
    6,
    60_000
  );
  if (!rate.allowed) {
    return jsonNoStore(
      {
        error: "Muitas tentativas MFA. Aguarde antes de tentar novamente.",
        retry_after_seconds: rate.retryAfterSeconds,
      },
      429
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Corpo da requisicao invalido." }, 400);
  }

  const parsed = verifySchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      { error: parsed.error.issues[0]?.message ?? "Dados invalidos." },
      400
    );
  }

  const { data: challengeData, error: challengeError } =
    await supabase.auth.mfa.challenge({
      factorId: parsed.data.factorId,
    });

  if (challengeError || !challengeData) {
    return jsonNoStore(
      { error: "Falha ao iniciar desafio MFA.", request_id: meta.requestId },
      400
    );
  }

  const { error: verifyError } = await supabase.auth.mfa.verify({
    factorId: parsed.data.factorId,
    challengeId: challengeData.id,
    code: parsed.data.code,
  });

  if (verifyError) {
    await recordColaboradorAudit(supabase, {
      acao: "mfa_verificado",
      entidade: "autenticacao",
      entidadeId: guard.colaborador.id,
      sucesso: false,
      detalhes: { motivo: "codigo_invalido" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return jsonNoStore(
      {
        error: "Codigo MFA invalido ou expirado.",
        request_id: meta.requestId,
      },
      401
    );
  }

  await recordColaboradorAudit(supabase, {
    acao: "mfa_verificado",
    entidade: "autenticacao",
    entidadeId: guard.colaborador.id,
    sucesso: true,
    detalhes: { aal: "aal2" },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return jsonNoStore({ ok: true, aal: "aal2" }, 200);
}
