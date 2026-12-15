import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/infra/supabase/admin";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { findColaboradorById } from "@/modules/colaboradores/repository";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import {
  AppServiceError,
  mapAppErrorResponse,
  requireActiveColaborador,
} from "@/shared/service-error";

const uuidSchema = z.string().uuid();

export async function DELETE(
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
        "Apenas administradores podem excluir colaboradores do historico.",
        meta.requestId
      );
    }

    const { data: aalData } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalData?.currentLevel !== "aal2") {
      throw new AppServiceError(
        403,
        "MFA_REQUIRED",
        "Verifique seu MFA (aal2) para gerenciar o historico de colaboradores.",
        meta.requestId
      );
    }

    const { data: target } = await findColaboradorById(supabase, id);

    const { data, error } = await supabase.rpc(
      "excluir_colaborador_historico",
      { p_colaborador_id: id }
    );

    if (error) {
      const code = error.code;
      throw new AppServiceError(
        code === "42501" ? 403 : code === "P0002" ? 404 : 400,
        "COLABORADOR_HISTORY_DELETE_FAILED",
        code === "P0002"
          ? "Colaborador nao encontrado."
          : "Desative o colaborador antes de remove-lo do historico.",
        meta.requestId
      );
    }

    const mode = (data as string | null) ?? "deleted";

    // Quando removido fisicamente de public.colaboradores, libera tambem o e-mail em auth.users
    if (mode === "deleted" && target?.auth_user_id) {
      try {
        const adminClient = createSupabaseAdminClient();
        await adminClient.auth.admin.deleteUser(target.auth_user_id);
      } catch {
        // Nao bloqueia a resposta se o usuario ja tiver sido removido do Auth
      }
    }

    return jsonNoStore(
      {
        ok: true,
        mode,
      },
      200
    );
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
