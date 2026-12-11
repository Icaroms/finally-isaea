-- Migration 010: Hardening da Recepção, Fila Comercial e Carteira de Clientes
-- Corrige:
--   [A1] Autorizacao de cancelamento quando status = 'em_atendimento'
--   [A2] Indice unico parcial impedindo cliente duplicado ativo na fila
--   [M5] Bloqueio de auto-encaminhamento para a mesma mesa
--   [M9] Paginacao antes das agregacoes em listar_carteira_clientes

-- ---------------------------------------------------------------------------
-- 1. [A2] Unicidade de cliente ativo na fila (aguardando ou em_atendimento)
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS uq_atendimentos_cliente_ativo_fila
    ON public.atendimentos_recepcao (cliente_id)
    WHERE excluido_em IS NULL AND status IN ('aguardando', 'em_atendimento');

-- ---------------------------------------------------------------------------
-- 2. [A1] Autorizacao estrita em cancelar_atendimento_recepcao
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancelar_atendimento_recepcao(
    p_atendimento_id UUID,
    p_motivo TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_papel TEXT;
    v_now TIMESTAMPTZ := now();
    v_row public.atendimentos_recepcao%ROWTYPE;
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();

    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'colaborador inativo ou nao autenticado' USING ERRCODE = '42501';
    END IF;

    IF p_motivo IS NULL OR char_length(btrim(p_motivo)) < 3 THEN
        RAISE EXCEPTION 'motivo de cancelamento obrigatorio';
    END IF;

    SELECT a.*
    INTO v_row
    FROM public.atendimentos_recepcao a
    WHERE a.id = p_atendimento_id
      AND a.excluido_em IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'atendimento nao encontrado ou excluido' USING ERRCODE = 'P0002';
    END IF;

    IF v_row.status NOT IN ('aguardando', 'em_atendimento') THEN
        RAISE EXCEPTION 'atendimento ja encerrado' USING ERRCODE = 'P0001';
    END IF;

    IF v_row.status = 'em_atendimento'
       AND v_row.atendente_id IS DISTINCT FROM v_actor_id
       AND v_actor_papel <> 'admin' THEN
        RAISE EXCEPTION 'apenas o atendente responsavel ou admin pode cancelar atendimento em andamento' USING ERRCODE = '42501';
    END IF;

    PERFORM set_config('app.allow_atendimento_transition', 'true', true);

    UPDATE public.atendimentos_recepcao
    SET status = 'cancelado',
        resumo_atendimento = left(btrim(p_motivo), 4000),
        finalizou_atendimento_em = v_now
    WHERE public.atendimentos_recepcao.id = p_atendimento_id;

    PERFORM set_config('app.allow_atendimento_transition', 'false', true);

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
        'cancelar_atendimento_recepcao',
        'atendimentos_recepcao',
        v_row.id,
        v_row.cliente_id,
        true,
        jsonb_build_object(
            'schema_version', 1,
            'motivo', btrim(p_motivo),
            'status_anterior', v_row.status
        )
    );
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. [M5] Bloqueio de auto-encaminhamento em finalizar_atendimento_comercial
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalizar_atendimento_comercial(
    p_atendimento_id UUID,
    p_resumo TEXT DEFAULT NULL,
    p_encaminhar_mesa TEXT DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    status TEXT,
    finalizou_atendimento_em TIMESTAMPTZ,
    encaminhado_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_papel TEXT;
    v_now TIMESTAMPTZ := now();
    v_row public.atendimentos_recepcao%ROWTYPE;
    v_resumo TEXT := NULLIF(btrim(COALESCE(p_resumo, '')), '');
    v_enc_mesa TEXT := NULLIF(btrim(COALESCE(p_encaminhar_mesa, '')), '');
    v_enc_id UUID := NULL;
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();

    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'colaborador inativo ou nao autenticado' USING ERRCODE = '42501';
    END IF;

    IF v_enc_mesa IS NOT NULL
       AND v_enc_mesa NOT IN ('consultor', 'administradora_principal', 'consultor_juridico') THEN
        RAISE EXCEPTION 'mesa de encaminhamento invalida';
    END IF;

    SELECT a.*
    INTO v_row
    FROM public.atendimentos_recepcao a
    WHERE a.id = p_atendimento_id
      AND a.excluido_em IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'atendimento nao encontrado ou excluido' USING ERRCODE = 'P0002';
    END IF;

    IF v_row.status <> 'em_atendimento' THEN
        RAISE EXCEPTION 'somente atendimentos em andamento podem ser finalizados' USING ERRCODE = 'P0001';
    END IF;

    IF v_row.atendente_id <> v_actor_id AND v_actor_papel <> 'admin' THEN
        RAISE EXCEPTION 'apenas o atendente responsavel ou admin pode finalizar este atendimento' USING ERRCODE = '42501';
    END IF;

    IF v_enc_mesa IS NOT NULL AND v_enc_mesa = v_row.mesa_destino THEN
        RAISE EXCEPTION 'nao e possivel encaminhar para a mesma mesa';
    END IF;

    PERFORM set_config('app.allow_atendimento_transition', 'true', true);

    UPDATE public.atendimentos_recepcao
    SET status = 'atendido',
        resumo_atendimento = v_resumo,
        finalizou_atendimento_em = v_now
    WHERE public.atendimentos_recepcao.id = p_atendimento_id;

    PERFORM set_config('app.allow_atendimento_transition', 'false', true);

    IF v_enc_mesa IS NOT NULL THEN
        INSERT INTO public.atendimentos_recepcao (
            visita_id,
            cliente_id,
            mesa_destino,
            status,
            beneficio_foco,
            observacao_recepcao,
            recepcionista_id,
            chegou_em,
            criado_por
        )
        VALUES (
            v_row.visita_id,
            v_row.cliente_id,
            v_enc_mesa,
            'aguardando',
            v_row.beneficio_foco,
            CASE
                WHEN v_resumo IS NOT NULL THEN left('Encaminhado: ' || v_resumo, 1000)
                ELSE 'Encaminhado de ' || v_row.mesa_destino
            END,
            v_actor_id,
            v_now,
            v_actor_id
        )
        RETURNING public.atendimentos_recepcao.id INTO v_enc_id;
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
        'finalizar_atendimento_comercial',
        'atendimentos_recepcao',
        v_row.id,
        v_row.cliente_id,
        true,
        jsonb_build_object(
            'schema_version', 1,
            'mesa_origem', v_row.mesa_destino,
            'encaminhar_mesa', v_enc_mesa,
            'encaminhado_id', v_enc_id
        )
    );

    RETURN QUERY
    SELECT
        v_row.id,
        'atendido'::text,
        v_now,
        v_enc_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. [M9] Otimizacao de listar_carteira_clientes (filtrar e paginar antes de agregar)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.listar_carteira_clientes(
    p_q TEXT DEFAULT NULL,
    p_beneficio TEXT DEFAULT NULL,
    p_limit INTEGER DEFAULT 100,
    p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
    id UUID,
    nome_completo TEXT,
    cpf_mascarado TEXT,
    data_nascimento DATE,
    telefone TEXT,
    telefone_tipo TEXT,
    telefone_acompanhante TEXT,
    nome_acompanhante TEXT,
    vinculo_acompanhante TEXT,
    email TEXT,
    observacoes_gerais TEXT,
    cadunico_status TEXT,
    cadunico_ultima_atualizacao DATE,
    indicador_id UUID,
    indicador_nome TEXT,
    indicador_avulso TEXT,
    cid_principal TEXT,
    cids_secundarios TEXT[],
    beneficio_interesse TEXT,
    beneficios TEXT[],
    total_casos BIGINT,
    total_mensagens BIGINT,
    criado_em TIMESTAMPTZ,
    atualizado_em TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_q TEXT := NULLIF(btrim(COALESCE(p_q, '')), '');
    v_digits TEXT := regexp_replace(COALESCE(p_q, ''), '\D', '', 'g');
    v_escaped TEXT;
    v_beneficio TEXT := NULLIF(btrim(COALESCE(p_beneficio, '')), '');
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200);
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
    IF NOT private.is_active_colaborador() THEN
        RETURN;
    END IF;

    IF v_q IS NOT NULL THEN
        v_escaped := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
    END IF;

    RETURN QUERY
    WITH page_clientes AS (
        SELECT
            cl.id,
            cl.nome_completo,
            cl.cpf_mascarado,
            cl.data_nascimento,
            cl.telefone,
            cl.telefone_tipo,
            cl.telefone_acompanhante,
            cl.nome_acompanhante,
            cl.vinculo_acompanhante,
            cl.email,
            cl.observacoes_gerais,
            cl.cadunico_status,
            cl.cadunico_ultima_atualizacao,
            cl.indicador_id,
            ind.nome AS indicador_nome,
            cl.indicador_avulso,
            cl.cid_principal,
            cl.cids_secundarios,
            cl.beneficio_interesse,
            cl.criado_em,
            cl.atualizado_em
        FROM public.clientes cl
        LEFT JOIN public.indicadores ind
          ON ind.id = cl.indicador_id
        WHERE cl.excluido_em IS NULL
          AND (
              v_q IS NULL
              OR cl.nome_completo ILIKE ('%' || v_escaped || '%') ESCAPE '\'
              OR (char_length(v_digits) = 11 AND cl.cpf = v_digits)
          )
          AND (
              v_beneficio IS NULL
              OR cl.beneficio_interesse = v_beneficio
              OR EXISTS (
                  SELECT 1
                  FROM public.casos_previdenciarios ca
                  WHERE ca.cliente_id = cl.id
                    AND ca.excluido_em IS NULL
                    AND ca.especie_beneficio = v_beneficio
              )
          )
        ORDER BY cl.nome_completo ASC
        LIMIT v_limit OFFSET v_offset
    )
    SELECT
        pc.id,
        pc.nome_completo,
        pc.cpf_mascarado,
        pc.data_nascimento,
        pc.telefone,
        pc.telefone_tipo,
        pc.telefone_acompanhante,
        pc.nome_acompanhante,
        pc.vinculo_acompanhante,
        pc.email,
        pc.observacoes_gerais,
        pc.cadunico_status,
        pc.cadunico_ultima_atualizacao,
        pc.indicador_id,
        pc.indicador_nome,
        pc.indicador_avulso,
        pc.cid_principal,
        pc.cids_secundarios,
        pc.beneficio_interesse,
        COALESCE(
            (
                SELECT ARRAY(
                    SELECT DISTINCT b
                    FROM (
                        SELECT pc.beneficio_interesse AS b
                        WHERE pc.beneficio_interesse IS NOT NULL
                        UNION
                        SELECT ca.especie_beneficio AS b
                        FROM public.casos_previdenciarios ca
                        WHERE ca.cliente_id = pc.id
                          AND ca.excluido_em IS NULL
                    ) sub
                    ORDER BY b
                )
            ),
            '{}'::text[]
        ) AS beneficios,
        (
            SELECT count(*)
            FROM public.casos_previdenciarios ca
            WHERE ca.cliente_id = pc.id
              AND ca.excluido_em IS NULL
        ) AS total_casos,
        (
            SELECT count(*)
            FROM public.atualizacoes_chat ac
            WHERE ac.cliente_id = pc.id
              AND ac.excluido_em IS NULL
        ) AS total_mensagens,
        pc.criado_em,
        pc.atualizado_em
    FROM page_clientes pc
    ORDER BY pc.nome_completo ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.cancelar_atendimento_recepcao(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finalizar_atendimento_comercial(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listar_carteira_clientes(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.cancelar_atendimento_recepcao(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalizar_atendimento_comercial(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.listar_carteira_clientes(TEXT, TEXT, INTEGER, INTEGER) TO authenticated;
