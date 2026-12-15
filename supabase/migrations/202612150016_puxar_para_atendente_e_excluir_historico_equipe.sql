-- ============================================================================
-- Migration 016:
-- 1) Permitir puxar atendimento em nome de outro colaborador ativo (mesa do atendente)
-- 2) Permitir excluir colaboradores inativos do historico em /equipe (preservando FKs/LGPD)
-- ============================================================================

DROP FUNCTION IF EXISTS public.puxar_atendimento_comercial(UUID);

CREATE OR REPLACE FUNCTION public.puxar_atendimento_comercial(
    p_atendimento_id UUID,
    p_atendente_id UUID DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    cliente_id UUID,
    mesa_destino TEXT,
    status TEXT,
    atendente_id UUID,
    iniciou_atendimento_em TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_papel TEXT;
    v_target_atendente_id UUID;
    v_target_ativo BOOLEAN;
    v_target_mesa TEXT;
    v_mesa_anterior TEXT;
    v_now TIMESTAMPTZ := now();
    v_row public.atendimentos_recepcao%ROWTYPE;
    v_exists BOOLEAN;
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();

    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'colaborador inativo ou nao autenticado' USING ERRCODE = '42501';
    END IF;

    v_target_atendente_id := COALESCE(p_atendente_id, v_actor_id);

    -- Valida se o atendente escolhido esta ativo e busca a mesa padrao do seu cargo
    SELECT (c.status = 'ativo'), ce.mesa_padrao
    INTO v_target_ativo, v_target_mesa
    FROM public.colaboradores c
    LEFT JOIN public.cargos_escritorio ce
        ON ce.id = c.cargo_funcao_id
       AND ce.ativo = true
    WHERE c.id = v_target_atendente_id;

    IF v_target_ativo IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'atendente selecionado nao encontrado ou inativo' USING ERRCODE = 'P0002';
    END IF;

    SELECT a.mesa_destino
    INTO v_mesa_anterior
    FROM public.atendimentos_recepcao a
    WHERE a.id = p_atendimento_id
      AND a.excluido_em IS NULL;

    PERFORM set_config('app.allow_atendimento_transition', 'true', true);

    UPDATE public.atendimentos_recepcao a
    SET status = 'em_atendimento',
        atendente_id = v_target_atendente_id,
        iniciou_atendimento_em = v_now,
        mesa_destino = COALESCE(v_target_mesa, a.mesa_destino),
        atendente_alvo_id = NULL
    WHERE a.id = p_atendimento_id
      AND a.excluido_em IS NULL
      AND a.status = 'aguardando'
    RETURNING a.* INTO v_row;

    PERFORM set_config('app.allow_atendimento_transition', 'false', true);

    IF v_row.id IS NULL THEN
        SELECT EXISTS (
            SELECT 1
            FROM public.atendimentos_recepcao a
            WHERE a.id = p_atendimento_id
              AND a.excluido_em IS NULL
        ) INTO v_exists;

        IF NOT v_exists THEN
            RAISE EXCEPTION 'atendimento nao encontrado ou excluido' USING ERRCODE = 'P0002';
        END IF;

        RAISE EXCEPTION 'atendimento ja foi puxado ou encerrado' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.logs_auditoria (
        colaborador_id,
        papel_no_momento,
        acao,
        entidade,
        entidade_id,
        cliente_id,
        sucesso,
        detalhes
    )
    VALUES (
        v_actor_id,
        v_actor_papel,
        'puxar_atendimento_comercial',
        'atendimentos_recepcao',
        v_row.id,
        v_row.cliente_id,
        true,
        jsonb_build_object(
            'schema_version', 1,
            'puxado_por', v_actor_id,
            'atendente_id', v_target_atendente_id,
            'mesa_anterior', v_mesa_anterior,
            'mesa_destino', v_row.mesa_destino,
            'visita_id', v_row.visita_id
        )
    );

    RETURN QUERY
    SELECT
        v_row.id,
        v_row.cliente_id,
        v_row.mesa_destino,
        v_row.status,
        v_row.atendente_id,
        v_row.iniciou_atendimento_em;
END;
$$;

REVOKE ALL ON FUNCTION public.puxar_atendimento_comercial(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.puxar_atendimento_comercial(UUID, UUID) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Exclusao de colaboradores inativos do historico em /equipe
-- ---------------------------------------------------------------------------
ALTER TABLE public.colaboradores
    ADD COLUMN IF NOT EXISTS oculto_historico BOOLEAN NOT NULL DEFAULT false;

GRANT SELECT (oculto_historico) ON public.colaboradores TO authenticated;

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

    SELECT c.status, c.email
    INTO v_target_status, v_target_email
    FROM public.colaboradores c
    WHERE c.id = p_colaborador_id;

    IF v_target_status IS NULL THEN
        RAISE EXCEPTION 'colaborador nao encontrado' USING ERRCODE = 'P0002';
    END IF;

    IF v_target_status <> 'inativo' THEN
        RAISE EXCEPTION 'desative o colaborador antes de remove-lo do historico' USING ERRCODE = 'P0001';
    END IF;

    BEGIN
        DELETE FROM public.colaboradores
        WHERE id = p_colaborador_id
          AND status = 'inativo';
    EXCEPTION
        WHEN foreign_key_violation THEN
            v_mode := 'hidden';
            UPDATE public.colaboradores
            SET oculto_historico = true
            WHERE id = p_colaborador_id
              AND status = 'inativo';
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
            'email', v_target_email
        )
    );

    RETURN v_mode;
END;
$$;

REVOKE ALL ON FUNCTION public.excluir_colaborador_historico(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.excluir_colaborador_historico(UUID) TO authenticated;
