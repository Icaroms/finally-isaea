import { type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getPublicSupabaseEnv } from "@/infra/env";
import { createSupabaseAdminClient } from "@/infra/supabase/admin";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import {
  findColaboradorById,
  recordColaboradorAudit,
} from "@/modules/colaboradores/repository";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import {
  AppServiceError,
  mapAppErrorResponse,
  requireActiveColaborador,
} from "@/shared/service-error";

const uuidSchema = z.string().uuid();

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOrigin(request)) {
    return jsonNoStore({ error: "Origem nao autorizada." }, 403);
  }

  const meta = extractRequestMeta(request);
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return jsonNoStore(
      { error: "Identificador de colaborador invalido." },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const actor = await requireActiveColaborador(supabase, meta);

    if (actor.papel !== "admin") {
      throw new AppServiceError(
        403,
        "FORBIDDEN",
        "Apenas administradores podem reenviar convites.",
        meta.requestId
      );
    }

    const { data: aalData } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalData?.currentLevel !== "aal2") {
      throw new AppServiceError(
        403,
        "MFA_REQUIRED",
        "Verifique seu MFA (aal2) para reenviar convites de acesso.",
        meta.requestId
      );
    }

    const { data: target, error: findError } = await findColaboradorById(
      supabase,
      id
    );
    if (findError || !target) {
      throw new AppServiceError(
        404,
        "NOT_FOUND",
        "Colaborador nao encontrado.",
        meta.requestId
      );
    }

    if (target.status !== "ativo") {
      throw new AppServiceError(
        409,
        "COLABORADOR_INACTIVE",
        "Nao e possivel reenviar convite para colaborador inativo.",
        meta.requestId
      );
    }

    const baseUrl = getPublicSupabaseEnv().appUrl.replace(/\/+$/, "");
    const redirectTo = `${baseUrl}/auth/callback`;
    const adminClient = createSupabaseAdminClient();
    let mode: "invite" | "email_otp" | "link" = "invite";
    let emailSent = false;
    let smtpError: string | null = null;
    let inviteLink: string | null = null;

    // 1. Tenta inviteUserByEmail (funciona se ainda nao houver registro em auth.users)
    const { error: inviteError } =
      await adminClient.auth.admin.inviteUserByEmail(target.email, {
        data: { nome_completo: target.nome_completo },
        redirectTo,
      });

    if (!inviteError) {
      mode = "invite";
      emailSent = true;
    } else {
      // 2. Usa client stateless (sem poluir cookies PKCE do admin) para disparar e-mail real via SMTP
      const { supabaseUrl, supabaseKey } = getPublicSupabaseEnv();
      const statelessAuth = createClient(supabaseUrl, supabaseKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error: otpError } = await statelessAuth.auth.signInWithOtp({
        email: target.email,
        options: {
          emailRedirectTo: redirectTo,
          shouldCreateUser: false,
        },
      });

      if (!otpError) {
        mode = "email_otp";
        emailSent = true;
      } else {
        smtpError = otpError.message || inviteError.message;

        // 3. Se o proprio SMTP recusou, gera link direto com token_hash (funciona em qualquer dispositivo sem PKCE)
        const generated = await adminClient.auth.admin.generateLink({
          type: "magiclink",
          email: target.email,
          options: { redirectTo },
        });

        const hashedToken = generated.data?.properties?.hashed_token;
        const directLink = hashedToken
          ? `${baseUrl}/auth/callback?token_hash=${encodeURIComponent(hashedToken)}&type=magiclink`
          : (generated.data?.properties?.action_link ?? null);

        if (!generated.error && directLink) {
          mode = "link";
          emailSent = false;
          inviteLink = directLink;
        } else {
          await recordColaboradorAudit(supabase, {
            acao: "reenviar_convite_colaborador",
            entidade: "colaboradores",
            entidadeId: target.id,
            sucesso: false,
            detalhes: {
              motivo: "falha_smtp_e_link",
              smtp_error: smtpError,
            },
            enderecoIp: meta.enderecoIp,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          });

          throw new AppServiceError(
            400,
            "RESEND_INVITE_FAILED",
            `Falha ao enviar e-mail (${smtpError}).`,
            meta.requestId
          );
        }
      }
    }

    await recordColaboradorAudit(supabase, {
      acao: "reenviar_convite_colaborador",
      entidade: "colaboradores",
      entidadeId: target.id,
      sucesso: true,
      detalhes: {
        email: target.email,
        mode,
        email_enviado: emailSent,
        smtp_error: smtpError,
      },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return jsonNoStore(
      {
        ok: true,
        mode,
        email_enviado: emailSent,
        smtp_error: smtpError,
        invite_link: inviteLink,
        sent_at: new Date().toISOString(),
        email: target.email,
        nome_completo: target.nome_completo,
      },
      200
    );
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
