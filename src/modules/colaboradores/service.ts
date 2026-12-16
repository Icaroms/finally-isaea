import type { SupabaseClient } from "@supabase/supabase-js";
import { getPublicSupabaseEnv } from "@/infra/env";
import { createSupabaseAdminClient } from "@/infra/supabase/admin";
import type { RequestMeta } from "@/shared/http";
import type {
  InviteColaboradorInput,
  OffboardColaboradorInput,
  UpdateColaboradorPapelInput,
} from "@/modules/colaboradores/schemas";
import {
  findColaboradorByAuthUserId,
  findColaboradorByEmail,
  findColaboradorById,
  insertColaboradorRecord,
  listAllColaboradores,
  markColaboradorInactiveRecord,
  recordColaboradorAudit,
  toColaboradorPublicDTO,
  updateColaboradorPapelRecord,
  type ColaboradorPublicDTO,
  type ColaboradorRecord,
} from "@/modules/colaboradores/repository";

export class ColaboradorServiceError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId: string
  ) {
    super(message);
    this.name = "ColaboradorServiceError";
  }
}

export interface AdminContext {
  admin: ColaboradorRecord;
}

export interface AdminGateway {
  inviteUserByEmail: (
    email: string,
    nomeCompleto: string,
    redirectTo: string
  ) => Promise<{
    authUserId: string | null;
    error: string | null;
    inviteLink?: string | null;
    emailSent?: boolean;
  }>;
  deleteUser: (authUserId: string) => Promise<void>;
  banAndRevokeUser: (authUserId: string) => Promise<boolean>;
}

function createDefaultAdminGateway(): AdminGateway {
  const adminClient = createSupabaseAdminClient();
  return {
    async inviteUserByEmail(email, nomeCompleto, redirectTo) {
      const firstTry = await adminClient.auth.admin.inviteUserByEmail(email, {
        data: { nome_completo: nomeCompleto },
        redirectTo,
      });

      if (!firstTry.error && firstTry.data.user?.id) {
        return {
          authUserId: firstTry.data.user.id,
          error: null,
          emailSent: true,
        };
      }

      // Se existir usuario orfao em auth.users (sem registro em public.colaboradores), limpa antes de tentar novamente
      if (
        firstTry.error &&
        /already\s+(been\s+)?registered/i.test(firstTry.error.message)
      ) {
        const { data: listed } = await adminClient.auth.admin.listUsers({
          page: 1,
          perPage: 1000,
        });
        const orphan = listed?.users?.find(
          (u) => u.email?.toLowerCase() === email.toLowerCase()
        );
        if (orphan?.id) {
          await adminClient.auth.admin.deleteUser(orphan.id);
          const retry = await adminClient.auth.admin.inviteUserByEmail(email, {
            data: { nome_completo: nomeCompleto },
            redirectTo,
          });
          if (!retry.error && retry.data.user?.id) {
            return {
              authUserId: retry.data.user.id,
              error: null,
              emailSent: true,
            };
          }
        }
      }

      // Fallback para limite de SMTP gratuito do Supabase (2 e-mails/hora): gera link direto de ativacao via generateLink
      const generated = await adminClient.auth.admin.generateLink({
        type: "invite",
        email,
        options: {
          data: { nome_completo: nomeCompleto },
          redirectTo,
        },
      });

      if (!generated.error && generated.data.user?.id) {
        const hashedToken = generated.data.properties?.hashed_token;
        const base = redirectTo.replace(/\/auth\/callback$/, "");
        const directLink = hashedToken
          ? `${base}/auth/callback?token_hash=${encodeURIComponent(hashedToken)}&type=invite`
          : (generated.data.properties?.action_link ?? null);
        return {
          authUserId: generated.data.user.id,
          error: null,
          inviteLink: directLink,
          emailSent: false,
        };
      }

      return {
        authUserId: null,
        error:
          generated.error?.message ??
          firstTry.error?.message ??
          "Falha ao criar convite no Auth.",
      };
    },
    async deleteUser(authUserId) {
      const { error } = await adminClient.auth.admin.deleteUser(authUserId);
      if (error) {
        throw new Error(error.message);
      }
    },
    async banAndRevokeUser(authUserId) {
      const { error: banError } =
        await adminClient.auth.admin.updateUserById(authUserId, {
          ban_duration: "876000h",
        });

      const { error: revokeError } = await adminClient.rpc(
        "revogar_sessoes_usuario",
        {
          p_auth_user_id: authUserId,
        }
      );

      return !banError && !revokeError;
    },
  };
}

export async function requireActiveAdminWithMfa(
  supabase: SupabaseClient,
  meta: RequestMeta
): Promise<AdminContext> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    throw new ColaboradorServiceError(
      401,
      "UNAUTHENTICATED",
      "Nao autenticado.",
      meta.requestId
    );
  }

  const { data: aalData, error: aalError } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

  if (aalError || aalData?.currentLevel !== "aal2") {
    await recordColaboradorAudit(supabase, {
      acao: "acesso_negado_mfa",
      entidade: "colaboradores",
      sucesso: false,
      detalhes: { motivo: "aal2_obrigatorio" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new ColaboradorServiceError(
      403,
      "MFA_REQUIRED",
      "Verificacao MFA (aal2) obrigatoria para operacoes administrativas.",
      meta.requestId
    );
  }

  const { data: actor, error: actorError } = await findColaboradorByAuthUserId(
    supabase,
    user.id
  );

  if (
    actorError ||
    !actor ||
    actor.status !== "ativo" ||
    actor.papel !== "admin"
  ) {
    await recordColaboradorAudit(supabase, {
      acao: "acesso_negado_admin",
      entidade: "colaboradores",
      sucesso: false,
      detalhes: { motivo: "papel_ou_status_nao_autorizado" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new ColaboradorServiceError(
      403,
      "FORBIDDEN",
      "Permissao administrativa obrigatoria.",
      meta.requestId
    );
  }

  return { admin: actor };
}

export async function listColaboradores(
  supabase: SupabaseClient,
  meta: RequestMeta
): Promise<ColaboradorPublicDTO[]> {
  await requireActiveAdminWithMfa(supabase, meta);

  const { data, error } = await listAllColaboradores(supabase);
  if (error) {
    throw new ColaboradorServiceError(
      500,
      "LIST_FAILED",
      "Falha ao listar colaboradores.",
      meta.requestId
    );
  }

  return data.map(toColaboradorPublicDTO);
}

export async function inviteColaborador(
  supabase: SupabaseClient,
  input: InviteColaboradorInput,
  meta: RequestMeta,
  gatewayFactory: () => AdminGateway = createDefaultAdminGateway
): Promise<
  ColaboradorPublicDTO & { invite_link?: string | null; email_enviado?: boolean }
> {
  const { admin } = await requireActiveAdminWithMfa(supabase, meta);

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new ColaboradorServiceError(
      503,
      "SERVICE_ROLE_UNCONFIGURED",
      "Configure SUPABASE_SERVICE_ROLE_KEY no servidor para enviar convites.",
      meta.requestId
    );
  }

  const { data: existingByEmail } = await findColaboradorByEmail(
    supabase,
    input.email
  );

  if (existingByEmail) {
    throw new ColaboradorServiceError(
      409,
      "EMAIL_ALREADY_EXISTS",
      existingByEmail.status === "inativo"
        ? "Este e-mail pertence a um colaborador desligado/arquivado. Remova-o em Desligados/Arquivados ou utilize outro e-mail."
        : "Ja existe colaborador cadastrado com este e-mail.",
      meta.requestId
    );
  }

  const baseUrl = getPublicSupabaseEnv().appUrl.replace(/\/+$/, "");
  const redirectTo = `${baseUrl}/auth/callback`;
  const gateway = gatewayFactory();
  const invited = await gateway.inviteUserByEmail(
    input.email,
    input.nome_completo,
    redirectTo
  );

  if (invited.error || !invited.authUserId) {
    await recordColaboradorAudit(supabase, {
      acao: "convidar_colaborador",
      entidade: "colaboradores",
      sucesso: false,
      detalhes: { motivo: "falha_convite_auth" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new ColaboradorServiceError(
      400,
      "INVITE_FAILED",
      "Nao foi possivel convidar este e-mail. Verifique se ja existe cadastro.",
      meta.requestId
    );
  }

  const { data: created, error: insertError } = await insertColaboradorRecord(
    supabase,
    {
      auth_user_id: invited.authUserId,
      nome_completo: input.nome_completo,
      email: input.email,
      papel: input.papel,
      criado_por: admin.id,
    }
  );

  if (insertError || !created) {
    try {
      await gateway.deleteUser(invited.authUserId);
    } catch {
      console.error("Falha critica no rollback de usuario convidado no Auth", {
        request_id: meta.requestId,
        auth_user_id: invited.authUserId,
      });
    }

    await recordColaboradorAudit(supabase, {
      acao: "convidar_colaborador",
      entidade: "colaboradores",
      sucesso: false,
      detalhes: { motivo: "falha_insercao_colaborador" },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new ColaboradorServiceError(
      409,
      "COLLABORATOR_INSERT_FAILED",
      "Nao foi possivel registrar o colaborador convidado.",
      meta.requestId
    );
  }

  await recordColaboradorAudit(supabase, {
    acao: "convidar_colaborador",
    entidade: "colaboradores",
    entidadeId: created.id,
    sucesso: true,
    detalhes: { papel: created.papel },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return {
    ...toColaboradorPublicDTO(created),
    invite_link: invited.inviteLink ?? null,
    email_enviado: invited.emailSent ?? true,
  };
}

export async function updateColaboradorPapel(
  supabase: SupabaseClient,
  targetId: string,
  input: UpdateColaboradorPapelInput,
  meta: RequestMeta
): Promise<ColaboradorPublicDTO> {
  const { admin } = await requireActiveAdminWithMfa(supabase, meta);

  const { data: existing, error: findError } = await findColaboradorById(
    supabase,
    targetId
  );

  if (findError || !existing) {
    throw new ColaboradorServiceError(
      404,
      "NOT_FOUND",
      "Colaborador nao encontrado.",
      meta.requestId
    );
  }

  if (existing.status !== "ativo") {
    throw new ColaboradorServiceError(
      409,
      "COLLABORATOR_INACTIVE",
      "Nao e permitido alterar o papel de um colaborador inativo.",
      meta.requestId
    );
  }

  if (existing.papel === input.papel) {
    throw new ColaboradorServiceError(
      409,
      "NO_CHANGE",
      "O colaborador ja possui este papel.",
      meta.requestId
    );
  }

  if (targetId === admin.id && input.papel !== "admin") {
    throw new ColaboradorServiceError(
      409,
      "SELF_DEMOTE_FORBIDDEN",
      "Um administrador nao pode rebaixar o proprio papel.",
      meta.requestId
    );
  }

  const { data: updated, error: updateError } =
    await updateColaboradorPapelRecord(supabase, targetId, input.papel);

  if (updateError || !updated) {
    const isLastAdmin = updateError?.includes(
      "cannot deactivate or demote the last active admin"
    );

    await recordColaboradorAudit(supabase, {
      acao: "alterar_papel_colaborador",
      entidade: "colaboradores",
      entidadeId: targetId,
      sucesso: false,
      detalhes: {
        motivo: isLastAdmin ? "ultimo_admin_ativo" : "falha_atualizacao",
      },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new ColaboradorServiceError(
      isLastAdmin ? 409 : 400,
      isLastAdmin ? "LAST_ADMIN_PROTECTED" : "UPDATE_FAILED",
      isLastAdmin
        ? "Nao e possivel rebaixar o ultimo administrador ativo."
        : "Nao foi possivel atualizar o papel do colaborador.",
      meta.requestId
    );
  }

  await recordColaboradorAudit(supabase, {
    acao: "alterar_papel_colaborador",
    entidade: "colaboradores",
    entidadeId: updated.id,
    sucesso: true,
    detalhes: {
      papel_anterior: existing.papel,
      papel_novo: updated.papel,
    },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return toColaboradorPublicDTO(updated);
}

export async function offboardColaborador(
  supabase: SupabaseClient,
  targetId: string,
  input: OffboardColaboradorInput,
  meta: RequestMeta,
  gatewayFactory: () => AdminGateway = createDefaultAdminGateway
): Promise<{ colaborador: ColaboradorPublicDTO; sessoesRevogadas: boolean }> {
  const { admin } = await requireActiveAdminWithMfa(supabase, meta);

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new ColaboradorServiceError(
      503,
      "SERVICE_ROLE_UNCONFIGURED",
      "Configure SUPABASE_SERVICE_ROLE_KEY no servidor para revogar sessoes no offboarding.",
      meta.requestId
    );
  }

  if (targetId === admin.id) {
    throw new ColaboradorServiceError(
      409,
      "SELF_OFFBOARD_FORBIDDEN",
      "Um administrador nao pode realizar o proprio desligamento.",
      meta.requestId
    );
  }

  const { data: existing, error: findError } = await findColaboradorById(
    supabase,
    targetId
  );

  if (findError || !existing) {
    throw new ColaboradorServiceError(
      404,
      "NOT_FOUND",
      "Colaborador nao encontrado.",
      meta.requestId
    );
  }

  if (existing.status === "inativo") {
    throw new ColaboradorServiceError(
      409,
      "ALREADY_INACTIVE",
      "Colaborador ja esta inativo.",
      meta.requestId
    );
  }

  const { data: updated, error: offboardError } =
    await markColaboradorInactiveRecord(supabase, targetId, admin.id);

  if (offboardError || !updated) {
    const isLastAdmin = offboardError?.includes(
      "cannot deactivate or demote the last active admin"
    );

    await recordColaboradorAudit(supabase, {
      acao: "offboard_colaborador",
      entidade: "colaboradores",
      entidadeId: targetId,
      sucesso: false,
      detalhes: {
        motivo_erro: isLastAdmin ? "ultimo_admin_ativo" : "falha_inativacao",
      },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new ColaboradorServiceError(
      isLastAdmin ? 409 : 400,
      isLastAdmin ? "LAST_ADMIN_PROTECTED" : "OFFBOARD_FAILED",
      isLastAdmin
        ? "Nao e possivel desativar o ultimo administrador ativo."
        : "Nao foi possivel desativar o colaborador.",
      meta.requestId
    );
  }

  let sessoesRevogadas = false;
  try {
    sessoesRevogadas = await gatewayFactory().banAndRevokeUser(
      existing.auth_user_id
    );
  } catch {
    sessoesRevogadas = false;
  }

  await recordColaboradorAudit(supabase, {
    acao: "offboard_colaborador",
    entidade: "colaboradores",
    entidadeId: updated.id,
    sucesso: true,
    detalhes: {
      motivo: input.motivo,
      sessoes_revogadas: sessoesRevogadas,
    },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return {
    colaborador: toColaboradorPublicDTO(updated),
    sessoesRevogadas,
  };
}
