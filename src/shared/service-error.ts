import type { SupabaseClient } from "@supabase/supabase-js";
import {
  findColaboradorByAuthUserId,
  recordColaboradorAudit,
  type ColaboradorRecord,
} from "@/modules/colaboradores/repository";
import { jsonNoStore, type RequestMeta } from "@/shared/http";

export class AppServiceError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId: string
  ) {
    super(message);
    this.name = "AppServiceError";
  }
}

export function mapAppErrorResponse(error: unknown, requestId: string) {
  if (error instanceof AppServiceError) {
    return jsonNoStore(
      {
        error: error.message,
        code: error.code,
        request_id: error.requestId,
      },
      error.status
    );
  }

  return jsonNoStore(
    {
      error: "Erro interno ao processar solicitacao.",
      code: "INTERNAL_ERROR",
      request_id: requestId,
    },
    500
  );
}

export async function requireActiveColaborador(
  supabase: SupabaseClient,
  meta: RequestMeta
): Promise<ColaboradorRecord> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    throw new AppServiceError(
      401,
      "UNAUTHENTICATED",
      "Nao autenticado.",
      meta.requestId
    );
  }

  const { data: actor, error: dbError } = await findColaboradorByAuthUserId(
    supabase,
    user.id
  );

  if (dbError || !actor || actor.status !== "ativo") {
    try {
      await recordColaboradorAudit(supabase, {
        acao: "acesso_negado_inativo",
        entidade: "colaboradores",
        sucesso: false,
        detalhes: { motivo: "colaborador_inativo_ou_nao_vinculado" },
        enderecoIp: meta.enderecoIp,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    } catch {
      // Nao mascara o 403 se o usuario nao estiver mapeado
    }

    throw new AppServiceError(
      403,
      "FORBIDDEN",
      "Acesso bloqueado: colaborador inativo ou sem vinculo.",
      meta.requestId
    );
  }

  return actor;
}
