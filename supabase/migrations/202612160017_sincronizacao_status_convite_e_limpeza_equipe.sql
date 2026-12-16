-- ============================================================================
-- Migration 017:
-- 1) Sincronizar status real de confirmacao do Auth (auth.users) na listagem de equipe
-- 2) Permitir cancelar convite pendente em 1 clique (exclusao fisica de colaboradores + auth.users)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.listar_colaboradores_com_status_auth()
RETURNS TABLE (
    id UUID,
    nome_completo TEXT,
    email TEXT,
    papel TEXT,
    status TEXT,
    cargo_funcao_id UUID,
    criado_em TIMESTAMPTZ,
    atualizado_em TIMESTAMPTZ,
    desativado_em TIMESTAMPTZ,
    email_confirmado BOOLEAN,
    convidado_em TIMESTAMPTZ,
    ultimo_acesso_em TIMESTAMPTZ,
    estado_acesso TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_papel TEXT;
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();

    IF v_actor_id IS NULL OR v_actor_papel <> 'admin' THEN
        RAISE EXCEPTION 'apenas administradores podem listar a equipe' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT
        c.id,
        c.nome_completo,
        c.email,
        c.papel,
        c.status,
        c.cargo_funcao_id,
        c.criado_em,
        c.atualizado_em,
        c.desativado_em,
        (u.email_confirmed_at IS NOT NULL) AS email_confirmado,
        u.invited_at AS convidado_em,
        u.last_sign_in_at AS ultimo_acesso_em,
        CASE
            WHEN c.status <> 'ativo' THEN 'inativo'
            WHEN u.email_confirmed_at IS NULL THEN 'convite_pendente'
            ELSE 'ativo'
        END AS estado_acesso
    FROM public.colaboradores c
    LEFT JOIN auth.users u ON u.id = c.auth_user_id
    WHERE c.oculto_historico = false
    ORDER BY c.nome_completo ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.listar_colaboradores_com_status_auth() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listar_colaboradores_com_status_auth() TO authenticated;

-- Atualiza excluir_colaborador_historico para tambem aceitar cancelamento de convite pendente
CREATE OR REPLACE FUNCTION public.excluir_colaborador_historico(
    p_colaborador_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_papel TEXT;
    v_target_status TEXT;
    v_target_email TEXT;
    v_target_confirmed BOOLEAN;
    v_mode TEXT := 'deleted';
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();

    IF v_actor_id IS NULL OR v_actor_papel <> 'admin' THEN
        RAISE EXCEPTION 'apenas administradores podem excluir colaboradores do historico' USING ERRCODE = '42501';
    END IF;

    IF p_colaborador_id = v_actor_id THEN
        RAISE EXCEPTION 'nao e permitido excluir a propria conta' USING ERRCODE = 'P0001';
    END IF;

    SELECT c.status, c.email, (u.email_confirmed_at IS NOT NULL)
    INTO v_target_status, v_target_email, v_target_confirmed
    FROM public.colaboradores c
    LEFT JOIN auth.users u ON u.id = c.auth_user_id
    WHERE c.id = p_colaborador_id;

    IF v_target_status IS NULL THEN
        RAISE EXCEPTION 'colaborador nao encontrado' USING ERRCODE = 'P0002';
    END IF;

    -- Permite excluir diretamente se for inativo OU se for convite pendente (nunca confirmou)
    IF v_target_status <> 'inativo' AND COALESCE(v_target_confirmed, false) = true THEN
        RAISE EXCEPTION 'desative o colaborador antes de remove-lo do historico' USING ERRCODE = 'P0001';
    END IF;

    BEGIN
        DELETE FROM public.colaboradores
        WHERE id = p_colaborador_id;
    EXCEPTION
        WHEN foreign_key_violation THEN
            v_mode := 'hidden';
            UPDATE public.colaboradores
            SET status = 'inativo',
                oculto_historico = true,
                desativado_em = COALESCE(desativado_em, now()),
                desativado_por = COALESCE(desativado_por, v_actor_id)
            WHERE id = p_colaborador_id;
    END;

    INSERT INTO public.logs_auditoria (
        colaborador_id,
        papel_no_momento,
        acao,
        entidade,
        entidade_id,
        sucesso,
        detalhes
    )
    VALUES (
        v_actor_id,
        v_actor_papel,
        'excluir_colaborador_historico',
        'colaboradores',
        p_colaborador_id,
        true,
        jsonb_build_object(
            'schema_version', 1,
            'modo', v_mode,
            'email', v_target_email,
            'convite_pendente', NOT COALESCE(v_target_confirmed, false)
        )
    );

    RETURN v_mode;
END;
$$;

REVOKE ALL ON FUNCTION public.excluir_colaborador_historico(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.excluir_colaborador_historico(UUID) TO authenticated;
