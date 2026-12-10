import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { recordColaboradorAudit } from "@/modules/colaboradores/repository";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return jsonNoStore({ error: "Origem nao autorizada." }, 403);
  }

  const meta = extractRequestMeta(request);
  const supabase = await createSupabaseServerClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    try {
      await recordColaboradorAudit(supabase, {
        acao: "logout",
        entidade: "autenticacao",
        sucesso: true,
        enderecoIp: meta.enderecoIp,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    } catch {
      // Nao impede logout se usuario estiver sem vinculo ativo
    }
  }

  const { error } = await supabase.auth.signOut();
  if (error) {
    return jsonNoStore(
      { error: "Falha ao encerrar sessao.", request_id: meta.requestId },
      500
    );
  }

  return jsonNoStore({ ok: true }, 200);
}
