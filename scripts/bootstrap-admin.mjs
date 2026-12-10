import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
const nomeCompleto = process.env.BOOTSTRAP_ADMIN_NAME?.trim();

if (!url || !serviceRoleKey || !email || !password || !nomeCompleto) {
  console.error(
    "Defina NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD e BOOTSTRAP_ADMIN_NAME."
  );
  process.exit(1);
}

if (password.length < 10) {
  console.error("BOOTSTRAP_ADMIN_PASSWORD deve ter ao menos 10 caracteres.");
  process.exit(1);
}

const adminClient = createClient(url, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const { data: existingAdmin, error: checkError } = await adminClient
    .from("colaboradores")
    .select("id")
    .eq("papel", "admin")
    .eq("status", "ativo")
    .limit(1)
    .maybeSingle();

  if (checkError) {
    throw new Error(
      `Falha ao verificar administradores existentes: ${checkError.message}`
    );
  }

  if (existingAdmin) {
    console.log("Ja existe administrador ativo cadastrado. Bootstrap cancelado.");
    return;
  }

  const { data: userCreated, error: authError } =
    await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { nome_completo: nomeCompleto },
    });

  if (authError || !userCreated.user) {
    throw new Error(
      `Falha ao criar usuario no Auth (verifique se o e-mail ja existe): ${authError?.message ?? "desconhecido"}`
    );
  }

  const { data: colab, error: insertError } = await adminClient
    .from("colaboradores")
    .insert({
      auth_user_id: userCreated.user.id,
      nome_completo: nomeCompleto,
      email,
      papel: "admin",
      status: "ativo",
    })
    .select("id, email, papel")
    .single();

  if (insertError || !colab) {
    const { error: deleteErr } = await adminClient.auth.admin.deleteUser(
      userCreated.user.id
    );
    if (deleteErr) {
      console.error(
        `Falha ao reverter usuario no Auth (${userCreated.user.id}): ${deleteErr.message}`
      );
    }
    throw new Error(
      `Falha ao inserir colaborador admin: ${insertError?.message ?? "desconhecido"}`
    );
  }

  const { error: auditError } = await adminClient.from("logs_auditoria").insert({
    colaborador_id: colab.id,
    papel_no_momento: "sistema",
    acao: "bootstrap_primeiro_admin",
    entidade: "colaboradores",
    entidade_id: colab.id,
    sucesso: true,
    detalhes: { schema_version: 1 },
  });

  if (auditError) {
    throw new Error(
      `Administrador criado (${colab.id}), mas falhou ao registrar auditoria: ${auditError.message}`
    );
  }

  console.log(
    `Administrador inicial provisionado com sucesso: ${colab.email} (${colab.id})`
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
