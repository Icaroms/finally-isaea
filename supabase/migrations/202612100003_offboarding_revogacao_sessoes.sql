-- Migration 003: Funcao administrativa para revogacao real de sessoes no offboarding
-- Referencia: ADR-0002

CREATE OR REPLACE FUNCTION public.revogar_sessoes_usuario(
    p_auth_user_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_deleted_sessions INTEGER := 0;
BEGIN
    IF p_auth_user_id IS NULL THEN
        RAISE EXCEPTION 'p_auth_user_id is required';
    END IF;

    DELETE FROM auth.refresh_tokens
    WHERE user_id = p_auth_user_id::text;

    DELETE FROM auth.sessions
    WHERE user_id = p_auth_user_id;

    GET DIAGNOSTICS v_deleted_sessions = ROW_COUNT;

    RETURN v_deleted_sessions;
END;
$$;

REVOKE ALL ON FUNCTION public.revogar_sessoes_usuario(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revogar_sessoes_usuario(UUID) TO service_role;
