-- Migration 006: Revogar EXECUTE publico na funcao de trigger sync_caso_prazo_fatal_trigger
-- Referencia: Supabase Security Advisor (0028)

REVOKE ALL ON FUNCTION public.sync_caso_prazo_fatal_trigger() FROM PUBLIC, anon, authenticated;
