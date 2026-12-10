import type { SupabaseClient } from "@supabase/supabase-js";
import {
  findColaboradorByAuthUserId,
  recordColaboradorAudit,
  type ColaboradorRecord,
} from "@/modules/colaboradores/repository";
import { jsonNoStore, type RequestMeta } from "@/shared/http";

export async function requireActiveColaboradorSession(
  supabase: SupabaseClient,
  meta: RequestMeta
): Promise<
  | { ok: true; colaborador: ColaboradorRecord }
  | { ok: false; response: ReturnType<typeof jsonNoStore> }
> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return {
      ok: false,
      response: jsonNoStore({ error: "Nao autenticado." }, 401),
    };
  }

  const { data: colaborador, error: dbError } =
    await findColaboradorByAuthUserId(supabase, user.id);

  if (dbError || !colaborador || colaborador.status !== "ativo") {
    try {
      await recordColaboradorAudit(supabase, {
        acao: "mfa_acesso_bloqueado",
        entidade: "autenticacao",
        sucesso: false,
        detalhes: { motivo: "colaborador_inativo_ou_nao_vinculado" },
        enderecoIp: meta.enderecoIp,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    } catch {
      // Nao bloqueia o signOut mesmo se auditoria falhar por usuario nao mapeado
    }

    await supabase.auth.signOut();

    return {
      ok: false,
      response: jsonNoStore(
        {
          error: "Acesso nao autorizado para este colaborador.",
          request_id: meta.requestId,
        },
        403
      ),
    };
  }

  return { ok: true, colaborador };
}
