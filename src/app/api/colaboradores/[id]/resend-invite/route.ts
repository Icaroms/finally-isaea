import { type NextRequest } from "next/server";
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
    let mode: "invite" | "recovery" = "invite";

    const { error: inviteError } =
      await adminClient.auth.admin.inviteUserByEmail(target.email, {
        data: { nome_completo: target.nome_completo },
        redirectTo,
      });

    if (inviteError) {
      const alreadyConfirmed = /already\s+(been\s+)?registered/i.test(
        inviteError.message
      );

      if (alreadyConfirmed) {
        // Fallback: envia link de recuperacao/ativacao de acesso valido para /auth/callback
        const { error: recoveryError } =
          await supabase.auth.resetPasswordForEmail(target.email, {
            redirectTo,
          });
        if (!recoveryError) {
          mode = "recovery";
        } else {
          await recordColaboradorAudit(supabase, {
            acao: "reenviar_convite_colaborador",
            entidade: "colaboradores",
            entidadeId: target.id,
            sucesso: false,
            detalhes: { motivo: "falha_recovery_fallback" },
            enderecoIp: meta.enderecoIp,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          });
          throw new AppServiceError(
            400,
            "RESEND_INVITE_FAILED",
            "Nao foi possivel reenviar o link de acesso agora. Aguarde alguns instantes e tente novamente.",
            meta.requestId
          );
        }
      } else {
        await recordColaboradorAudit(supabase, {
          acao: "reenviar_convite_colaborador",
          entidade: "colaboradores",
          entidadeId: target.id,
          sucesso: false,
          detalhes: { motivo: "falha_auth_invite" },
          enderecoIp: meta.enderecoIp,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        });

        throw new AppServiceError(
          400,
          "RESEND_INVITE_FAILED",
          "Nao foi possivel reenviar o convite agora. Tente novamente em instantes.",
          meta.requestId
        );
      }
    }

    await recordColaboradorAudit(supabase, {
      acao: "reenviar_convite_colaborador",
      entidade: "colaboradores",
      entidadeId: target.id,
      sucesso: true,
      detalhes: { email: target.email, mode },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return jsonNoStore(
      {
        ok: true,
        mode,
        email: target.email,
        nome_completo: target.nome_completo,
      },
      200
    );
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
