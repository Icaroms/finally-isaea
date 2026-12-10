import { createClient } from "@supabase/supabase-js";
import { getPublicSupabaseEnv } from "@/infra/env";

/**
 * Cliente administrativo com SUPABASE_SERVICE_ROLE_KEY.
 * Uso estritamente proibido em rotas de negocio.
 * Reservado exclusivamente para convite de colaboradores, offboarding e rotinas internas auditadas.
 */
export function createSupabaseAdminClient() {
  if (typeof window !== "undefined") {
    throw new Error("Admin client nao pode ser executado no browser.");
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY nao configurada.");
  }

  const { supabaseUrl } = getPublicSupabaseEnv();

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
