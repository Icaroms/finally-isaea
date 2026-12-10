-- Migration 002: Mover helpers SECURITY DEFINER para schema privado e revogar EXECUTE de anon
-- Referencia: ADR-0002 e Supabase Security Advisor (0028)

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;

-- ---------------------------------------------------------------------------
-- 1. Funcoes helper internas no schema private (fora da Data API)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.current_colaborador_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT c.id
    FROM public.colaboradores c
    WHERE c.auth_user_id = auth.uid()
      AND c.status = 'ativo'
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.is_active_colaborador()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.colaboradores c
        WHERE c.auth_user_id = auth.uid()
          AND c.status = 'ativo'
    );
$$;

CREATE OR REPLACE FUNCTION private.current_colaborador_papel()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT c.papel
    FROM public.colaboradores c
    WHERE c.auth_user_id = auth.uid()
      AND c.status = 'ativo'
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION private.current_colaborador_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_active_colaborador() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_colaborador_papel() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.current_colaborador_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_active_colaborador() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_colaborador_papel() TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Atualizar policies para referenciar schema private
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS colaboradores_select_self_or_admin ON public.colaboradores;
CREATE POLICY colaboradores_select_self_or_admin
    ON public.colaboradores
    FOR SELECT
    TO authenticated
    USING (
        private.is_active_colaborador()
        AND (
            auth_user_id = auth.uid()
            OR (
                private.current_colaborador_papel() = 'admin'
                AND (auth.jwt() ->> 'aal') = 'aal2'
            )
        )
    );

DROP POLICY IF EXISTS colaboradores_insert_admin ON public.colaboradores;
CREATE POLICY colaboradores_insert_admin
    ON public.colaboradores
    FOR INSERT
    TO authenticated
    WITH CHECK (
        private.current_colaborador_papel() = 'admin'
        AND (auth.jwt() ->> 'aal') = 'aal2'
    );

DROP POLICY IF EXISTS colaboradores_update_admin ON public.colaboradores;
CREATE POLICY colaboradores_update_admin
    ON public.colaboradores
    FOR UPDATE
    TO authenticated
    USING (
        private.current_colaborador_papel() = 'admin'
        AND (auth.jwt() ->> 'aal') = 'aal2'
    )
    WITH CHECK (
        private.current_colaborador_papel() = 'admin'
        AND (auth.jwt() ->> 'aal') = 'aal2'
    );

DROP POLICY IF EXISTS logs_auditoria_select_admin ON public.logs_auditoria;
CREATE POLICY logs_auditoria_select_admin
    ON public.logs_auditoria
    FOR SELECT
    TO authenticated
    USING (
        private.current_colaborador_papel() = 'admin'
        AND (auth.jwt() ->> 'aal') = 'aal2'
    );

-- Remover wrappers antigos do schema public exposto
DROP FUNCTION IF EXISTS public.current_colaborador_id();
DROP FUNCTION IF EXISTS public.is_active_colaborador();
DROP FUNCTION IF EXISTS public.current_colaborador_papel();

-- ---------------------------------------------------------------------------
-- 3. Atualizar RPC listar_colaboradores_ativos_resumo e revogar anon nas RPCs
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.listar_colaboradores_ativos_resumo()
RETURNS TABLE (
    id UUID,
    nome_completo TEXT,
    papel TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT c.id, c.nome_completo, c.papel
    FROM public.colaboradores c
    WHERE private.is_active_colaborador()
      AND c.status = 'ativo'
    ORDER BY c.nome_completo ASC;
$$;

REVOKE ALL ON FUNCTION public.listar_colaboradores_ativos_resumo() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listar_colaboradores_ativos_resumo() TO authenticated;

REVOKE ALL ON FUNCTION public.registrar_auditoria(TEXT, TEXT, UUID, UUID, UUID, BOOLEAN, JSONB, INET, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_auditoria(TEXT, TEXT, UUID, UUID, UUID, BOOLEAN, JSONB, INET, TEXT, UUID) TO authenticated;
