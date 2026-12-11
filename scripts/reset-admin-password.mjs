import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const newPassword = process.env.ADMIN_NEW_PASSWORD;

if (!url || !serviceRoleKey || !email || !newPassword) {
  console.error(
    "Defina NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_EMAIL e ADMIN_NEW_PASSWORD."
  );
  process.exit(1);
}

if (newPassword.length < 10) {
  console.error("ADMIN_NEW_PASSWORD deve ter ao menos 10 caracteres.");
  process.exit(1);
}

const adminClient = createClient(url, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const { data: colab, error: colabError } = await adminClient
    .from("colaboradores")
    .select("id, auth_user_id, email, papel, status")
    .eq("email", email)
    .eq("papel", "admin")
    .eq("status", "ativo")
    .maybeSingle();

  if (colabError || !colab) {
    throw new Error(
      `Administrador ativo nao encontrado para ${email}: ${colabError?.message ?? "nao encontrado"}`
    );
  }

  const { error: updateError } = await adminClient.auth.admin.updateUserById(
    colab.auth_user_id,
    {
      password: newPassword,
      email_confirm: true,
    }
  );

  if (updateError) {
    throw new Error(`Falha ao redefinir senha: ${updateError.message}`);
  }

  console.log(`Senha do administrador ${colab.email} redefinida com sucesso.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
