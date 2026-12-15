-- ============================================================================
-- Migration 015: Ao puxar atendimento, mover automaticamente para a mesa do atendente
-- ============================================================================

CREATE OR REPLACE FUNCTION public.puxar_atendimento_comercial(
    p_atendimento_id UUID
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
    v_actor_mesa TEXT;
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

    -- Identifica a mesa padrao vinculada ao cargo do colaborador que esta puxando
    SELECT ce.mesa_padrao
    INTO v_actor_mesa
    FROM public.colaboradores c
    LEFT JOIN public.cargos_escritorio ce
        ON ce.id = c.cargo_funcao_id
       AND ce.ativo = true
    WHERE c.id = v_actor_id;

    SELECT a.mesa_destino
    INTO v_mesa_anterior
    FROM public.atendimentos_recepcao a
    WHERE a.id = p_atendimento_id
      AND a.excluido_em IS NULL;

    PERFORM set_config('app.allow_atendimento_transition', 'true', true);

    UPDATE public.atendimentos_recepcao a
    SET status = 'em_atendimento',
        atendente_id = v_actor_id,
        iniciou_atendimento_em = v_now,
        mesa_destino = COALESCE(v_actor_mesa, a.mesa_destino),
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

REVOKE ALL ON FUNCTION public.puxar_atendimento_comercial(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.puxar_atendimento_comercial(UUID) TO authenticated;
