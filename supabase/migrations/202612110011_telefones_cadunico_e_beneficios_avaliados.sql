-- Migration 011: Telefones adicionais (+), CadUnico 'possui_sem_data', beneficio 'avaliar' e avaliacao multi-beneficio no Comercial

-- ---------------------------------------------------------------------------
-- 1. Novas colunas e constraints em public.clientes
-- ---------------------------------------------------------------------------
ALTER TABLE public.clientes
    ADD COLUMN IF NOT EXISTS telefones_adicionais JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS beneficios_avaliados TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE public.clientes
    DROP CONSTRAINT IF EXISTS clientes_cadunico_status_check,
    ADD CONSTRAINT clientes_cadunico_status_check CHECK (
        cadunico_status IN ('nao_informado', 'nao_possui', 'possui', 'possui_sem_data')
    );

ALTER TABLE public.clientes
    DROP CONSTRAINT IF EXISTS clientes_beneficio_interesse_check,
    ADD CONSTRAINT clientes_beneficio_interesse_check CHECK (
        beneficio_interesse IS NULL OR beneficio_interesse IN (
            'avaliar',
            'B31_auxilio_incapacidade',
            'B32_aposentadoria_incapacidade',
            'B41_aposentadoria_idade',
            'B42_aposentadoria_tempo',
            'B46_aposentadoria_especial',
            'B87_bpc_deficiencia',
            'B88_bpc_idoso',
            'B21_pensao_morte',
            'B91_auxilio_acidente',
            'revisao',
            'planejamento',
            'outro'
        )
    );

ALTER TABLE public.clientes
    ADD CONSTRAINT chk_clientes_telefones_adicionais CHECK (
        jsonb_typeof(telefones_adicionais) = 'array'
        AND jsonb_array_length(telefones_adicionais) <= 10
        AND octet_length(telefones_adicionais::text) <= 4096
    );

ALTER TABLE public.atendimentos_recepcao
    DROP CONSTRAINT IF EXISTS atendimentos_recepcao_beneficio_foco_check,
    ADD CONSTRAINT atendimentos_recepcao_beneficio_foco_check CHECK (
        beneficio_foco IS NULL OR beneficio_foco IN (
            'avaliar',
            'B31_auxilio_incapacidade',
            'B32_aposentadoria_incapacidade',
            'B41_aposentadoria_idade',
            'B42_aposentadoria_tempo',
            'B46_aposentadoria_especial',
            'B87_bpc_deficiencia',
            'B88_bpc_idoso',
            'B21_pensao_morte',
            'B91_auxilio_acidente',
            'revisao',
            'planejamento',
            'outro'
        )
    );

CREATE OR REPLACE FUNCTION public.validate_clientes_ext_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_cid TEXT;
    v_ben TEXT;
    v_indicador_ativo BOOLEAN;
BEGIN
    IF NEW.cids_secundarios IS NULL THEN
        NEW.cids_secundarios := '{}';
    END IF;

    IF COALESCE(array_length(NEW.cids_secundarios, 1), 0) > 10 THEN
        RAISE EXCEPTION 'limite maximo de 10 CIDs secundarios por cliente';
    END IF;

    FOREACH v_cid IN ARRAY NEW.cids_secundarios LOOP
        IF v_cid IS NULL OR v_cid !~ '^[A-Z][0-9]{2}(\.[0-9A-Z]{1,2})?$' THEN
            RAISE EXCEPTION 'CID-10 secundario invalido: %', COALESCE(v_cid, 'NULL');
        END IF;
    END LOOP;

    IF NEW.beneficios_avaliados IS NULL THEN
        NEW.beneficios_avaliados := '{}';
    END IF;

    IF COALESCE(array_length(NEW.beneficios_avaliados, 1), 0) > 12 THEN
        RAISE EXCEPTION 'limite maximo de 12 beneficios avaliados por cliente';
    END IF;

    FOREACH v_ben IN ARRAY NEW.beneficios_avaliados LOOP
        IF v_ben IS NULL OR v_ben NOT IN (
            'B31_auxilio_incapacidade',
            'B32_aposentadoria_incapacidade',
            'B41_aposentadoria_idade',
            'B42_aposentadoria_tempo',
            'B46_aposentadoria_especial',
            'B87_bpc_deficiencia',
            'B88_bpc_idoso',
            'B21_pensao_morte',
            'B91_auxilio_acidente',
            'revisao',
            'planejamento',
            'outro'
        ) THEN
            RAISE EXCEPTION 'beneficio avaliado invalido: %', COALESCE(v_ben, 'NULL');
        END IF;
    END LOOP;

    IF NEW.indicador_id IS NOT NULL AND (
        TG_OP = 'INSERT' OR NEW.indicador_id IS DISTINCT FROM OLD.indicador_id
    ) THEN
        SELECT EXISTS (
            SELECT 1
            FROM public.indicadores i
            WHERE i.id = NEW.indicador_id
              AND i.ativo = true
        ) INTO v_indicador_ativo;

        IF NOT v_indicador_ativo THEN
            RAISE EXCEPTION 'indicador_id deve referenciar indicador ativo';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_clientes_ext_write() FROM PUBLIC, anon, authenticated;

GRANT SELECT (
    telefones_adicionais,
    beneficios_avaliados
) ON public.clientes TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. RPC finalizar_atendimento_comercial com avaliacao de 1+ beneficios
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.finalizar_atendimento_comercial(UUID, TEXT, TEXT);
CREATE FUNCTION public.finalizar_atendimento_comercial(
    p_atendimento_id UUID,
    p_resumo TEXT DEFAULT NULL,
    p_encaminhar_mesa TEXT DEFAULT NULL,
    p_beneficios_avaliados TEXT[] DEFAULT NULL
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
    v_bens TEXT[] := NULL;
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

    IF p_beneficios_avaliados IS NOT NULL AND array_length(p_beneficios_avaliados, 1) > 0 THEN
        SELECT ARRAY(
            SELECT DISTINCT b
            FROM unnest(p_beneficios_avaliados) AS b
            WHERE b IS NOT NULL AND btrim(b) <> ''
            ORDER BY b
        ) INTO v_bens;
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
        beneficio_foco = COALESCE(v_bens[1], beneficio_foco),
        finalizou_atendimento_em = v_now
    WHERE public.atendimentos_recepcao.id = p_atendimento_id;

    PERFORM set_config('app.allow_atendimento_transition', 'false', true);

    IF v_bens IS NOT NULL AND array_length(v_bens, 1) > 0 THEN
        UPDATE public.clientes cl
        SET beneficios_avaliados = v_bens,
            beneficio_interesse = v_bens[1]
        WHERE cl.id = v_row.cliente_id
          AND cl.excluido_em IS NULL;
    END IF;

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
            COALESCE(v_bens[1], v_row.beneficio_foco),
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
            'encaminhado_id', v_enc_id,
            'beneficios_avaliados', COALESCE(v_bens, '{}'::text[])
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
-- 3. RPC listar_carteira_clientes incluindo telefones_adicionais e beneficios_avaliados
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.listar_carteira_clientes(TEXT, TEXT, INTEGER, INTEGER);
CREATE FUNCTION public.listar_carteira_clientes(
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
    telefones_adicionais JSONB,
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
    beneficios_avaliados TEXT[],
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
            cl.telefones_adicionais,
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
            cl.beneficios_avaliados,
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
              OR v_beneficio = ANY(cl.beneficios_avaliados)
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
        pc.telefones_adicionais,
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
        pc.beneficios_avaliados,
        COALESCE(
            (
                SELECT ARRAY(
                    SELECT DISTINCT b
                    FROM (
                        SELECT pc.beneficio_interesse AS b
                        WHERE pc.beneficio_interesse IS NOT NULL
                        UNION
                        SELECT unnest(pc.beneficios_avaliados) AS b
                        UNION
                        SELECT ca.especie_beneficio AS b
                        FROM public.casos_previdenciarios ca
                        WHERE ca.cliente_id = pc.id
                          AND ca.excluido_em IS NULL
                    ) sub
                    WHERE b IS NOT NULL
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

REVOKE ALL ON FUNCTION public.finalizar_atendimento_comercial(UUID, TEXT, TEXT, TEXT[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listar_carteira_clientes(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.finalizar_atendimento_comercial(UUID, TEXT, TEXT, TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.listar_carteira_clientes(TEXT, TEXT, INTEGER, INTEGER) TO authenticated;
