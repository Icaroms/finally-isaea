import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";

export async function GET(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: "Nao autenticado." },
      { status: 401, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const { data: colaborador, error: dbError } = await supabase
    .from("colaboradores")
    .select("id, nome_completo, email, papel, status")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  if (dbError || !colaborador || colaborador.status !== "ativo") {
    const requestId = crypto.randomUUID();
    const userAgent = request.headers.get("user-agent");

    await supabase.rpc("registrar_auditoria", {
      p_acao: "acesso_negado_me",
      p_entidade: "colaboradores",
      p_sucesso: false,
      p_detalhes: { schema_version: 1, motivo: "colaborador_inativo_ou_nao_vinculado" },
      p_user_agent: userAgent,
      p_request_id: requestId,
    });

    return NextResponse.json(
      { error: "Acesso negado.", request_id: requestId },
      { status: 403, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  return NextResponse.json(colaborador, {
    status: 200,
    headers: { "Cache-Control": "private, no-store" },
  });
}
