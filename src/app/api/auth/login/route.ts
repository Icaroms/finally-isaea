import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import {
  findColaboradorByAuthUserId,
  recordColaboradorAudit,
} from "@/modules/colaboradores/repository";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { checkRateLimit } from "@/shared/rate-limit";

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return jsonNoStore({ error: "Origem nao autorizada." }, 403);
  }

  const meta = extractRequestMeta(request);
  const rateKey = `login:${meta.enderecoIp ?? "unknown"}`;
  const rate = checkRateLimit(rateKey, 10, 60_000);
  if (!rate.allowed) {
    return jsonNoStore(
      {
        error: "Muitas tentativas de login. Aguarde antes de tentar novamente.",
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

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore({ error: "Credenciais invalidas." }, 401);
  }

  const supabase = await createSupabaseServerClient();
  const { data: authData, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email.toLowerCase(),
    password: parsed.data.password,
  });

  if (error || !authData.user) {
    return jsonNoStore({ error: "Credenciais invalidas." }, 401);
  }

  const { data: colaborador, error: dbError } =
    await findColaboradorByAuthUserId(supabase, authData.user.id);

  if (dbError || !colaborador || colaborador.status !== "ativo") {
    try {
      await recordColaboradorAudit(supabase, {
        acao: "login_bloqueado",
        entidade: "autenticacao",
        sucesso: false,
        detalhes: { motivo: "colaborador_inativo_ou_nao_vinculado" },
        enderecoIp: meta.enderecoIp,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    } catch {
      // Prossegue para garantir revogacao imediata do cookie
    }

    await supabase.auth.signOut();

    return jsonNoStore(
      {
        error: "Acesso bloqueado: colaborador inativo ou nao cadastrado.",
        request_id: meta.requestId,
      },
      403
    );
  }

  await recordColaboradorAudit(supabase, {
    acao: "login_sucesso",
    entidade: "autenticacao",
    entidadeId: colaborador.id,
    sucesso: true,
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return jsonNoStore({ ok: true }, 200);
}
