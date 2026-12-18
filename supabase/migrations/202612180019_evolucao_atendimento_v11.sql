-- Migration 019: Evolucao operacional (Etapa de desfecho, Voltar para a fila, Prioridades,
-- Representante Legal/Curador com CPF protegido, Situacao Gov.br, Indicador engajado e Historico)
-- 100% aditiva e retrocompativel para rollback seguro.

-- ---------------------------------------------------------------------------
-- 1. Colunas aditivas em public.clientes (preservando CPF/representante_cpf revogados)
-- ---------------------------------------------------------------------------
ALTER TABLE public.clientes
    ADD COLUMN IF NOT EXISTS possui_representante BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS representante_tipo TEXT CHECK (
        representante_tipo IS NULL OR representante_tipo IN ('representante_legal', 'curador')
    ),
    ADD COLUMN IF NOT EXISTS representante_nome TEXT CHECK (
        representante_nome IS NULL OR char_length(btrim(representante_nome)) <= 160
    ),
    ADD COLUMN IF NOT EXISTS representante_vinculo TEXT CHECK (
        representante_vinculo IS NULL OR char_length(btrim(representante_vinculo)) <= 60
    ),
    ADD COLUMN IF NOT EXISTS representante_cpf CHAR(11) CHECK (
        representante_cpf IS NULL OR representante_cpf ~ '^[0-9]{11}$'
    ),
    ADD COLUMN IF NOT EXISTS representante_cpf_mascarado TEXT GENERATED ALWAYS AS (
        CASE
            WHEN representante_cpf IS NOT NULL AND char_length(representante_cpf) = 11
            THEN '***.' || substr(representante_cpf, 4, 3) || '.' || substr(representante_cpf, 7, 3) || '-**'
            ELSE NULL
        END
    ) STORED,
    ADD COLUMN IF NOT EXISTS govbr_situacao TEXT NOT NULL DEFAULT 'nao_informado' CHECK (
        govbr_situacao IN ('nao_informado', 'senha_informada', 'precisa_recuperar', 'nao_possui')
    ),
    ADD COLUMN IF NOT EXISTS govbr_observacao TEXT CHECK (
        govbr_observacao IS NULL OR char_length(btrim(govbr_observacao)) <= 500
    ),
    ADD COLUMN IF NOT EXISTS sem_indicador BOOLEAN NOT NULL DEFAULT false;

-- GRANT SELECT estritamente por coluna (NUNCA expor representante_cpf via SELECT direto!)
GRANT SELECT (
    possui_representante,
    representante_tipo,
    representante_nome,
    representante_vinculo,
    representante_cpf_mascarado,
    govbr_situacao,
    govbr_observacao,
    sem_indicador
) ON public.clientes TO authenticated;

CREATE INDEX IF NOT EXISTS idx_clientes_representante_cpf_ativo
    ON public.clientes (representante_cpf)
    WHERE excluido_em IS NULL AND representante_cpf IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. Coluna aditiva em public.indicadores
-- ---------------------------------------------------------------------------
ALTER TABLE public.indicadores
    ADD COLUMN IF NOT EXISTS engajado BOOLEAN NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------------
-- 3. Colunas aditivas em public.atendimentos_recepcao
-- ---------------------------------------------------------------------------
ALTER TABLE public.atendimentos_recepcao
    ADD COLUMN IF NOT EXISTS prioridades TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS etapa_desfecho TEXT CHECK (
        etapa_desfecho IS NULL OR etapa_desfecho IN (
            'triagem_orientacao',
            'analise_cnis_meuinss',
            'pendente_documentacao',
            'aguardando_retorno',
            'encaminhado_pagamento_banco',
            'contrato_fechado',
            'sem_perfil_nao_fechou'
        )
    );

CREATE INDEX IF NOT EXISTS idx_atendimentos_etapa_desfecho
    ON public.atendimentos_recepcao (cliente_id, finalizou_atendimento_em DESC)
    WHERE excluido_em IS NULL AND etapa_desfecho IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Atualizar buscar_clientes_ativos para incluir busca por representante
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.buscar_clientes_ativos(
    p_q TEXT DEFAULT NULL,
    p_limit INTEGER DEFAULT 50,
    p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
    id UUID,
    nome_completo TEXT,
    cpf_mascarado TEXT,
    data_nascimento DATE,
    telefone TEXT,
    email TEXT,
    observacoes_gerais TEXT,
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
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
    IF NOT private.is_active_colaborador() THEN
        RETURN;
    END IF;

    IF v_q IS NOT NULL THEN
        v_escaped := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
    END IF;

    RETURN QUERY
    SELECT
        cl.id,
        cl.nome_completo,
        cl.cpf_mascarado,
        cl.data_nascimento,
        cl.telefone,
        cl.email,
        cl.observacoes_gerais,
        cl.criado_em,
        cl.atualizado_em
    FROM public.clientes cl
    WHERE cl.excluido_em IS NULL
      AND (
          v_q IS NULL
          OR cl.nome_completo ILIKE ('%' || v_escaped || '%') ESCAPE '\'
          OR COALESCE(cl.representante_nome, '') ILIKE ('%' || v_escaped || '%') ESCAPE '\'
          OR (char_length(v_digits) = 11 AND (cl.cpf = v_digits OR cl.representante_cpf = v_digits))
      )
    ORDER BY cl.nome_completo ASC
    LIMIT v_limit OFFSET v_offset;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Atualizar obter_dados_sensiveis_cliente_aal2 e lote para incluir representante_cpf (MFA aal2)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.obter_dados_sensiveis_cliente_aal2(UUID);
CREATE FUNCTION public.obter_dados_sensiveis_cliente_aal2(
    p_cliente_id UUID
)
RETURNS TABLE (
    cliente_id UUID,
    cpf TEXT,
    possui_senha_gov BOOLEAN,
    pode_ver_senha_gov BOOLEAN,
    senha_gov_ciphertext TEXT,
    senha_gov_iv TEXT,
    senha_gov_auth_tag TEXT,
    key_version SMALLINT,
    representante_cpf TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_papel TEXT;
    v_aal TEXT;
    v_cpf TEXT;
    v_rep_cpf TEXT;
    v_cf public.clientes_cofre%ROWTYPE;
    v_pode_gov BOOLEAN;
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();
    v_aal := COALESCE(auth.jwt() ->> 'aal', '');

    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'colaborador inativo ou nao autenticado' USING ERRCODE = '42501';
    END IF;

    IF v_aal <> 'aal2' THEN
        RAISE EXCEPTION 'verificacao MFA (aal2) obrigatoria para visualizar CPF e senha Gov.br' USING ERRCODE = '42501';
    END IF;

    SELECT cl.cpf, cl.representante_cpf
    INTO v_cpf, v_rep_cpf
    FROM public.clientes cl
    WHERE cl.id = p_cliente_id
      AND cl.excluido_em IS NULL;

    IF v_cpf IS NULL THEN
        RAISE EXCEPTION 'cliente nao encontrado ou excluido' USING ERRCODE = 'P0002';
    END IF;

    SELECT *
    INTO v_cf
    FROM public.clientes_cofre cf
    WHERE cf.cliente_id = p_cliente_id;

    v_pode_gov := v_actor_papel IN ('admin', 'advogado', 'analista');

    INSERT INTO public.logs_auditoria (
        colaborador_id, papel_no_momento, acao, entidade, entidade_id, cliente_id, sucesso, detalhes
    )
    VALUES (
        v_actor_id, v_actor_papel, 'revelar_dados_sensiveis_cliente', 'clientes',
        p_cliente_id, p_cliente_id, true,
        jsonb_build_object(
            'schema_version', 1,
            'aal', 'aal2',
            'acesso_senha_gov', (v_pode_gov AND v_cf.cliente_id IS NOT NULL),
            'possui_representante_cpf', (v_rep_cpf IS NOT NULL)
        )
    );

    RETURN QUERY
    SELECT
        p_cliente_id,
        v_cpf::text,
        (v_cf.cliente_id IS NOT NULL) AS possui_senha_gov,
        v_pode_gov AS pode_ver_senha_gov,
        CASE WHEN v_pode_gov THEN v_cf.senha_gov_ciphertext ELSE NULL END,
        CASE WHEN v_pode_gov THEN v_cf.senha_gov_iv ELSE NULL END,
        CASE WHEN v_pode_gov THEN v_cf.senha_gov_auth_tag ELSE NULL END,
        CASE WHEN v_pode_gov THEN v_cf.key_version ELSE NULL END,
        v_rep_cpf::text;
END;
$$;

DROP FUNCTION IF EXISTS public.obter_dados_sensiveis_lote_aal2(UUID[]);
CREATE FUNCTION public.obter_dados_sensiveis_lote_aal2(
    p_cliente_ids UUID[]
)
RETURNS TABLE (
    cliente_id UUID,
    cpf TEXT,
    possui_senha_gov BOOLEAN,
    pode_ver_senha_gov BOOLEAN,
    senha_gov_ciphertext TEXT,
    senha_gov_iv TEXT,
    senha_gov_auth_tag TEXT,
    key_version SMALLINT,
    representante_cpf TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_papel TEXT;
    v_aal TEXT;
    v_pode_gov BOOLEAN;
    v_count INTEGER;
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();
    v_aal := COALESCE(auth.jwt() ->> 'aal', '');

    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'colaborador inativo ou nao autenticado' USING ERRCODE = '42501';
    END IF;

    IF v_aal <> 'aal2' THEN
        RAISE EXCEPTION 'verificacao MFA (aal2) obrigatoria para visualizar CPF e senha Gov.br' USING ERRCODE = '42501';
    END IF;

    v_count := COALESCE(array_length(p_cliente_ids, 1), 0);
    IF v_count = 0 THEN
        RETURN;
    END IF;

    IF v_count > 200 THEN
        RAISE EXCEPTION 'limite maximo de 200 clientes por consulta em lote';
    END IF;

    v_pode_gov := v_actor_papel IN ('admin', 'advogado', 'analista');

    INSERT INTO public.logs_auditoria (
        colaborador_id, papel_no_momento, acao, entidade, sucesso, detalhes
    )
    VALUES (
        v_actor_id, v_actor_papel, 'revelar_dados_sensiveis_lote', 'clientes', true,
        jsonb_build_object(
            'schema_version', 1,
            'aal', 'aal2',
            'quantidade_clientes', v_count,
            'acesso_senha_gov', v_pode_gov
        )
    );

    RETURN QUERY
    SELECT
        cl.id AS cliente_id,
        cl.cpf::text,
        (cf.cliente_id IS NOT NULL) AS possui_senha_gov,
        v_pode_gov AS pode_ver_senha_gov,
        CASE WHEN v_pode_gov THEN cf.senha_gov_ciphertext ELSE NULL END,
        CASE WHEN v_pode_gov THEN cf.senha_gov_iv ELSE NULL END,
        CASE WHEN v_pode_gov THEN cf.senha_gov_auth_tag ELSE NULL END,
        CASE WHEN v_pode_gov THEN cf.key_version ELSE NULL END,
        cl.representante_cpf::text
    FROM public.clientes cl
    LEFT JOIN public.clientes_cofre cf
      ON cf.cliente_id = cl.id
    WHERE cl.id = ANY(p_cliente_ids)
      AND cl.excluido_em IS NULL;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Atualizar finalizar_atendimento_comercial (parametros novos ao final com DEFAULT NULL)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.finalizar_atendimento_comercial(UUID, TEXT, TEXT, TEXT[], BOOLEAN, BOOLEAN);
CREATE FUNCTION public.finalizar_atendimento_comercial(
    p_atendimento_id UUID,
    p_resumo TEXT DEFAULT NULL,
    p_encaminhar_mesa TEXT DEFAULT NULL,
    p_beneficios_avaliados TEXT[] DEFAULT NULL,
    p_contrato_assinado BOOLEAN DEFAULT NULL,
    p_procuracao_assinada BOOLEAN DEFAULT NULL,
    p_etapa_desfecho TEXT DEFAULT NULL,
    p_govbr_situacao TEXT DEFAULT NULL,
    p_govbr_observacao TEXT DEFAULT NULL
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
    v_cl_contrato BOOLEAN;
    v_cl_procuracao BOOLEAN;
    v_resumo TEXT := NULLIF(btrim(COALESCE(p_resumo, '')), '');
    v_enc_mesa TEXT := NULLIF(btrim(COALESCE(p_encaminhar_mesa, '')), '');
    v_etapa TEXT := NULLIF(btrim(COALESCE(p_etapa_desfecho, '')), '');
    v_gov_sit TEXT := NULLIF(btrim(COALESCE(p_govbr_situacao, '')), '');
    v_gov_obs TEXT := NULLIF(btrim(COALESCE(p_govbr_observacao, '')), '');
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

    IF v_etapa IS NOT NULL AND v_etapa NOT IN (
        'triagem_orientacao',
        'analise_cnis_meuinss',
        'pendente_documentacao',
        'aguardando_retorno',
        'encaminhado_pagamento_banco',
        'contrato_fechado',
        'sem_perfil_nao_fechou'
    ) THEN
        RAISE EXCEPTION 'etapa de desfecho invalida';
    END IF;

    IF v_gov_sit IS NOT NULL AND v_gov_sit NOT IN (
        'nao_informado', 'senha_informada', 'precisa_recuperar', 'nao_possui'
    ) THEN
        RAISE EXCEPTION 'situacao Gov.br invalida';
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

    IF p_contrato_assinado IS NOT NULL OR p_procuracao_assinada IS NOT NULL THEN
        SELECT cl.contrato_assinado, cl.procuracao_assinada
        INTO v_cl_contrato, v_cl_procuracao
        FROM public.clientes cl
        WHERE cl.id = v_row.cliente_id
          AND cl.excluido_em IS NULL
        FOR UPDATE;

        IF (v_cl_contrato = true AND p_contrato_assinado = false AND v_actor_papel <> 'admin')
           OR (v_cl_procuracao = true AND p_procuracao_assinada = false AND v_actor_papel <> 'admin') THEN
            RAISE EXCEPTION 'apenas admin pode reverter assinatura ja registrada' USING ERRCODE = '42501';
        END IF;
    END IF;

    PERFORM set_config('app.allow_atendimento_transition', 'true', true);

    UPDATE public.atendimentos_recepcao
    SET status = 'atendido',
        resumo_atendimento = v_resumo,
        etapa_desfecho = COALESCE(v_etapa, etapa_desfecho),
        beneficio_foco = COALESCE(v_bens[1], beneficio_foco),
        finalizou_atendimento_em = v_now
    WHERE public.atendimentos_recepcao.id = p_atendimento_id;

    PERFORM set_config('app.allow_atendimento_transition', 'false', true);

    IF (v_bens IS NOT NULL AND array_length(v_bens, 1) > 0)
       OR p_contrato_assinado IS NOT NULL
       OR p_procuracao_assinada IS NOT NULL
       OR v_gov_sit IS NOT NULL
       OR p_govbr_observacao IS NOT NULL THEN
        UPDATE public.clientes cl
        SET beneficios_avaliados = CASE
                WHEN v_bens IS NOT NULL AND array_length(v_bens, 1) > 0 THEN v_bens
                ELSE cl.beneficios_avaliados
            END,
            beneficio_interesse = CASE
                WHEN v_bens IS NOT NULL AND array_length(v_bens, 1) > 0 THEN v_bens[1]
                ELSE cl.beneficio_interesse
            END,
            contrato_assinado = COALESCE(p_contrato_assinado, cl.contrato_assinado),
            contrato_assinado_em = CASE
                WHEN p_contrato_assinado IS NULL THEN cl.contrato_assinado_em
                WHEN p_contrato_assinado = true THEN COALESCE(cl.contrato_assinado_em, v_now)
                ELSE NULL
            END,
            procuracao_assinada = COALESCE(p_procuracao_assinada, cl.procuracao_assinada),
            procuracao_assinada_em = CASE
                WHEN p_procuracao_assinada IS NULL THEN cl.procuracao_assinada_em
                WHEN p_procuracao_assinada = true THEN COALESCE(cl.procuracao_assinada_em, v_now)
                ELSE NULL
            END,
            govbr_situacao = COALESCE(v_gov_sit, cl.govbr_situacao),
            govbr_observacao = CASE
                WHEN p_govbr_observacao IS NOT NULL THEN v_gov_obs
                ELSE cl.govbr_observacao
            END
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
            prioridades,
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
            COALESCE(v_row.prioridades, '{}'::text[]),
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
        colaborador_id, papel_no_momento, acao, entidade, entidade_id, cliente_id, sucesso, detalhes
    )
    VALUES (
        v_actor_id, v_actor_papel, 'finalizar_atendimento_comercial', 'atendimentos_recepcao',
        v_row.id, v_row.cliente_id, true,
        jsonb_build_object(
            'schema_version', 1,
            'mesa_origem', v_row.mesa_destino,
            'encaminhar_mesa', v_enc_mesa,
            'encaminhado_id', v_enc_id,
            'etapa_desfecho', v_etapa,
            'beneficios_avaliados', COALESCE(v_bens, '{}'::text[]),
            'contrato_assinado', p_contrato_assinado,
            'procuracao_assinada', p_procuracao_assinada
        )
    );

    RETURN QUERY
    SELECT v_row.id, 'atendido'::text, v_now, v_enc_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Novas RPCs: devolver_atendimento_fila e atualizar_prioridades_atendimento
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.devolver_atendimento_fila(
    p_atendimento_id UUID
)
RETURNS TABLE (
    id UUID,
    status TEXT,
    mesa_destino TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_papel TEXT;
    v_row public.atendimentos_recepcao%ROWTYPE;
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();

    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'colaborador inativo ou nao autenticado' USING ERRCODE = '42501';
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
        RAISE EXCEPTION 'somente atendimentos em andamento podem voltar para a fila' USING ERRCODE = 'P0001';
    END IF;

    IF v_row.atendente_id <> v_actor_id AND v_actor_papel <> 'admin' THEN
        RAISE EXCEPTION 'apenas o atendente responsavel ou admin pode devolver este atendimento para a fila' USING ERRCODE = '42501';
    END IF;

    PERFORM set_config('app.allow_atendimento_transition', 'true', true);

    UPDATE public.atendimentos_recepcao
    SET status = 'aguardando',
        atendente_id = NULL,
        iniciou_atendimento_em = NULL
    WHERE public.atendimentos_recepcao.id = p_atendimento_id;

    PERFORM set_config('app.allow_atendimento_transition', 'false', true);

    INSERT INTO public.logs_auditoria (
        colaborador_id, papel_no_momento, acao, entidade, entidade_id, cliente_id, sucesso, detalhes
    )
    VALUES (
        v_actor_id, v_actor_papel, 'devolver_atendimento_fila', 'atendimentos_recepcao',
        v_row.id, v_row.cliente_id, true,
        jsonb_build_object(
            'schema_version', 1,
            'atendente_anterior_id', v_row.atendente_id,
            'mesa_destino', v_row.mesa_destino
        )
    );

    RETURN QUERY
    SELECT v_row.id, 'aguardando'::text, v_row.mesa_destino;
END;
$$;

CREATE OR REPLACE FUNCTION public.atualizar_prioridades_atendimento(
    p_atendimento_id UUID,
    p_prioridades TEXT[] DEFAULT '{}'
)
RETURNS TABLE (
    id UUID,
    prioridades TEXT[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_papel TEXT;
    v_row public.atendimentos_recepcao%ROWTYPE;
    v_clean TEXT[];
    v_p TEXT;
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();

    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'colaborador inativo ou nao autenticado' USING ERRCODE = '42501';
    END IF;

    SELECT ARRAY(
        SELECT DISTINCT p
        FROM unnest(COALESCE(p_prioridades, '{}'::text[])) AS p
        WHERE p IS NOT NULL AND btrim(p) <> ''
        ORDER BY p
    ) INTO v_clean;

    FOREACH v_p IN ARRAY v_clean LOOP
        IF v_p NOT IN (
            'pagamento_banco',
            'fragilidade_saude',
            'extrema_necessidade',
            'preferencial_60_mais',
            'acompanhamento_prioritario'
        ) THEN
            RAISE EXCEPTION 'prioridade invalida: %', v_p;
        END IF;
    END LOOP;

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
        RAISE EXCEPTION 'somente atendimentos ativos podem ter prioridades alteradas' USING ERRCODE = 'P0001';
    END IF;

    PERFORM set_config('app.allow_atendimento_transition', 'true', true);

    UPDATE public.atendimentos_recepcao
    SET prioridades = v_clean
    WHERE public.atendimentos_recepcao.id = p_atendimento_id;

    PERFORM set_config('app.allow_atendimento_transition', 'false', true);

    INSERT INTO public.logs_auditoria (
        colaborador_id, papel_no_momento, acao, entidade, entidade_id, cliente_id, sucesso, detalhes
    )
    VALUES (
        v_actor_id, v_actor_papel, 'atualizar_prioridades_atendimento', 'atendimentos_recepcao',
        v_row.id, v_row.cliente_id, true,
        jsonb_build_object('schema_version', 1, 'prioridades', v_clean)
    );

    RETURN QUERY
    SELECT v_row.id, v_clean;
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Atualizar listar_atendimentos_dia e listar_carteira_clientes (aditivo ao final)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.listar_atendimentos_dia(DATE, TEXT);
CREATE FUNCTION public.listar_atendimentos_dia(
    p_data DATE DEFAULT NULL,
    p_mesa TEXT DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    visita_id UUID,
    cliente_id UUID,
    cliente_nome TEXT,
    cliente_cpf_mascarado TEXT,
    cliente_data_nascimento DATE,
    cliente_telefone TEXT,
    cliente_telefone_tipo TEXT,
    cliente_beneficio_interesse TEXT,
    cliente_indicador_nome TEXT,
    cliente_contrato_assinado BOOLEAN,
    cliente_procuracao_assinada BOOLEAN,
    mesa_destino TEXT,
    status TEXT,
    beneficio_foco TEXT,
    observacao_recepcao TEXT,
    resumo_atendimento TEXT,
    recepcionista_id UUID,
    recepcionista_nome TEXT,
    atendente_id UUID,
    atendente_nome TEXT,
    atendente_cargo TEXT,
    atendente_alvo_id UUID,
    atendente_alvo_nome TEXT,
    atendente_alvo_cargo TEXT,
    chegou_em TIMESTAMPTZ,
    iniciou_atendimento_em TIMESTAMPTZ,
    finalizou_atendimento_em TIMESTAMPTZ,
    encerrado_automaticamente BOOLEAN,
    server_now TIMESTAMPTZ,
    prioridades TEXT[],
    etapa_desfecho TEXT,
    ultima_etapa_cliente TEXT,
    possui_representante BOOLEAN,
    representante_tipo TEXT,
    representante_nome TEXT,
    representante_vinculo TEXT,
    representante_cpf_mascarado TEXT,
    govbr_situacao TEXT,
    govbr_observacao TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_target_date DATE := COALESCE(p_data, (now() AT TIME ZONE 'America/Sao_Paulo')::date);
    v_start TIMESTAMPTZ := (v_target_date::timestamp AT TIME ZONE 'America/Sao_Paulo');
    v_end TIMESTAMPTZ := ((v_target_date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo');
    v_now TIMESTAMPTZ := now();
    v_mesa TEXT := NULLIF(btrim(COALESCE(p_mesa, '')), '');
BEGIN
    IF NOT private.is_active_colaborador() THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        a.id,
        a.visita_id,
        a.cliente_id,
        cl.nome_completo AS cliente_nome,
        cl.cpf_mascarado AS cliente_cpf_mascarado,
        cl.data_nascimento AS cliente_data_nascimento,
        cl.telefone AS cliente_telefone,
        cl.telefone_tipo AS cliente_telefone_tipo,
        cl.beneficio_interesse AS cliente_beneficio_interesse,
        COALESCE(ind.nome, cl.indicador_avulso) AS cliente_indicador_nome,
        cl.contrato_assinado AS cliente_contrato_assinado,
        cl.procuracao_assinada AS cliente_procuracao_assinada,
        a.mesa_destino,
        a.status,
        a.beneficio_foco,
        a.observacao_recepcao,
        a.resumo_atendimento,
        a.recepcionista_id,
        rec.nome_completo AS recepcionista_nome,
        a.atendente_id,
        ate.nome_completo AS atendente_nome,
        ate_cg.nome AS atendente_cargo,
        a.atendente_alvo_id,
        alvo.nome_completo AS atendente_alvo_nome,
        alvo_cg.nome AS atendente_alvo_cargo,
        a.chegou_em,
        a.iniciou_atendimento_em,
        a.finalizou_atendimento_em,
        a.encerrado_automaticamente,
        v_now AS server_now,
        COALESCE(a.prioridades, '{}'::text[]) AS prioridades,
        a.etapa_desfecho,
        (
            SELECT prev.etapa_desfecho
            FROM public.atendimentos_recepcao prev
            WHERE prev.cliente_id = a.cliente_id
              AND prev.excluido_em IS NULL
              AND prev.id <> a.id
              AND prev.etapa_desfecho IS NOT NULL
            ORDER BY prev.finalizou_atendimento_em DESC NULLS LAST, prev.chegou_em DESC
            LIMIT 1
        ) AS ultima_etapa_cliente,
        cl.possui_representante,
        cl.representante_tipo,
        cl.representante_nome,
        cl.representante_vinculo,
        cl.representante_cpf_mascarado,
        cl.govbr_situacao,
        cl.govbr_observacao
    FROM public.atendimentos_recepcao a
    JOIN public.clientes cl
      ON cl.id = a.cliente_id
     AND cl.excluido_em IS NULL
    LEFT JOIN public.indicadores ind
      ON ind.id = cl.indicador_id
    JOIN public.colaboradores rec
      ON rec.id = a.recepcionista_id
    LEFT JOIN public.colaboradores ate
      ON ate.id = a.atendente_id
    LEFT JOIN public.cargos_escritorio ate_cg
      ON ate_cg.id = ate.cargo_funcao_id
    LEFT JOIN public.colaboradores alvo
      ON alvo.id = a.atendente_alvo_id
    LEFT JOIN public.cargos_escritorio alvo_cg
      ON alvo_cg.id = alvo.cargo_funcao_id
    WHERE a.excluido_em IS NULL
      AND a.chegou_em >= v_start
      AND a.chegou_em < v_end
      AND (v_mesa IS NULL OR a.mesa_destino = v_mesa)
    ORDER BY a.chegou_em ASC;
END;
$$;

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
    contrato_assinado BOOLEAN,
    contrato_assinado_em TIMESTAMPTZ,
    procuracao_assinada BOOLEAN,
    procuracao_assinada_em TIMESTAMPTZ,
    possui_senha_gov BOOLEAN,
    total_casos BIGINT,
    total_mensagens BIGINT,
    criado_em TIMESTAMPTZ,
    atualizado_em TIMESTAMPTZ,
    possui_representante BOOLEAN,
    representante_tipo TEXT,
    representante_nome TEXT,
    representante_vinculo TEXT,
    representante_cpf_mascarado TEXT,
    govbr_situacao TEXT,
    govbr_observacao TEXT,
    sem_indicador BOOLEAN,
    ultima_etapa_desfecho TEXT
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
            cl.contrato_assinado,
            cl.contrato_assinado_em,
            cl.procuracao_assinada,
            cl.procuracao_assinada_em,
            cl.criado_em,
            cl.atualizado_em,
            cl.possui_representante,
            cl.representante_tipo,
            cl.representante_nome,
            cl.representante_vinculo,
            cl.representante_cpf_mascarado,
            cl.govbr_situacao,
            cl.govbr_observacao,
            cl.sem_indicador
        FROM public.clientes cl
        LEFT JOIN public.indicadores ind
          ON ind.id = cl.indicador_id
        WHERE cl.excluido_em IS NULL
          AND (
              v_q IS NULL
              OR cl.nome_completo ILIKE ('%' || v_escaped || '%') ESCAPE '\'
              OR COALESCE(cl.representante_nome, '') ILIKE ('%' || v_escaped || '%') ESCAPE '\'
              OR COALESCE(ind.nome, cl.indicador_avulso, '') ILIKE ('%' || v_escaped || '%') ESCAPE '\'
              OR (char_length(v_digits) = 11 AND (cl.cpf = v_digits OR cl.representante_cpf = v_digits))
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
        pc.contrato_assinado,
        pc.contrato_assinado_em,
        pc.procuracao_assinada,
        pc.procuracao_assinada_em,
        EXISTS (
            SELECT 1
            FROM public.clientes_cofre cf
            WHERE cf.cliente_id = pc.id
        ) AS possui_senha_gov,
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
        pc.atualizado_em,
        pc.possui_representante,
        pc.representante_tipo,
        pc.representante_nome,
        pc.representante_vinculo,
        pc.representante_cpf_mascarado,
        pc.govbr_situacao,
        pc.govbr_observacao,
        pc.sem_indicador,
        (
            SELECT a.etapa_desfecho
            FROM public.atendimentos_recepcao a
            WHERE a.cliente_id = pc.id
              AND a.excluido_em IS NULL
              AND a.etapa_desfecho IS NOT NULL
            ORDER BY a.finalizou_atendimento_em DESC NULLS LAST, a.chegou_em DESC
            LIMIT 1
        ) AS ultima_etapa_desfecho
    FROM page_clientes pc
    ORDER BY pc.nome_completo ASC;
END;
$$;

-- ---------------------------------------------------------------------------
-- 9. Nova RPC: listar_historico_atendimentos (paginada e filtrada no servidor)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.listar_historico_atendimentos(
    p_q TEXT DEFAULT NULL,
    p_mesa TEXT DEFAULT NULL,
    p_etapa TEXT DEFAULT NULL,
    p_atendente_id UUID DEFAULT NULL,
    p_periodo TEXT DEFAULT '7dias',
    p_limit INTEGER DEFAULT 100,
    p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
    id UUID,
    visita_id UUID,
    cliente_id UUID,
    cliente_nome TEXT,
    cliente_cpf_mascarado TEXT,
    representante_nome TEXT,
    representante_tipo TEXT,
    cliente_indicador_nome TEXT,
    mesa_destino TEXT,
    status TEXT,
    prioridades TEXT[],
    etapa_desfecho TEXT,
    atendente_id UUID,
    atendente_nome TEXT,
    recepcionista_nome TEXT,
    chegou_em TIMESTAMPTZ,
    iniciou_atendimento_em TIMESTAMPTZ,
    finalizou_atendimento_em TIMESTAMPTZ,
    resumo_atendimento TEXT,
    observacao_recepcao TEXT,
    encerrado_automaticamente BOOLEAN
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
    v_mesa TEXT := NULLIF(btrim(COALESCE(p_mesa, '')), '');
    v_etapa TEXT := NULLIF(btrim(COALESCE(p_etapa, '')), '');
    v_periodo TEXT := COALESCE(NULLIF(btrim(COALESCE(p_periodo, '')), ''), '7dias');
    v_hoje_sp DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
    v_start TIMESTAMPTZ := NULL;
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200);
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
    IF NOT private.is_active_colaborador() THEN
        RETURN;
    END IF;

    IF v_q IS NOT NULL THEN
        v_escaped := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
    END IF;

    IF v_periodo = 'hoje' THEN
        v_start := (v_hoje_sp::timestamp AT TIME ZONE 'America/Sao_Paulo');
    ELSIF v_periodo = '7dias' THEN
        v_start := ((v_hoje_sp - 6)::timestamp AT TIME ZONE 'America/Sao_Paulo');
    ELSIF v_periodo = '30dias' THEN
        v_start := ((v_hoje_sp - 29)::timestamp AT TIME ZONE 'America/Sao_Paulo');
    END IF;

    RETURN QUERY
    SELECT
        a.id,
        a.visita_id,
        a.cliente_id,
        cl.nome_completo AS cliente_nome,
        cl.cpf_mascarado AS cliente_cpf_mascarado,
        cl.representante_nome,
        cl.representante_tipo,
        COALESCE(ind.nome, cl.indicador_avulso) AS cliente_indicador_nome,
        a.mesa_destino,
        a.status,
        COALESCE(a.prioridades, '{}'::text[]) AS prioridades,
        a.etapa_desfecho,
        a.atendente_id,
        ate.nome_completo AS atendente_nome,
        rec.nome_completo AS recepcionista_nome,
        a.chegou_em,
        a.iniciou_atendimento_em,
        a.finalizou_atendimento_em,
        a.resumo_atendimento,
        a.observacao_recepcao,
        a.encerrado_automaticamente
    FROM public.atendimentos_recepcao a
    JOIN public.clientes cl
      ON cl.id = a.cliente_id
    LEFT JOIN public.indicadores ind
      ON ind.id = cl.indicador_id
    JOIN public.colaboradores rec
      ON rec.id = a.recepcionista_id
    LEFT JOIN public.colaboradores ate
      ON ate.id = a.atendente_id
    WHERE a.excluido_em IS NULL
      AND (v_start IS NULL OR a.chegou_em >= v_start)
      AND (v_mesa IS NULL OR a.mesa_destino = v_mesa)
      AND (v_etapa IS NULL OR a.etapa_desfecho = v_etapa)
      AND (p_atendente_id IS NULL OR a.atendente_id = p_atendente_id)
      AND (
          v_q IS NULL
          OR cl.nome_completo ILIKE ('%' || v_escaped || '%') ESCAPE '\'
          OR COALESCE(cl.representante_nome, '') ILIKE ('%' || v_escaped || '%') ESCAPE '\'
          OR COALESCE(ind.nome, cl.indicador_avulso, '') ILIKE ('%' || v_escaped || '%') ESCAPE '\'
          OR COALESCE(ate.nome_completo, '') ILIKE ('%' || v_escaped || '%') ESCAPE '\'
          OR COALESCE(a.resumo_atendimento, '') ILIKE ('%' || v_escaped || '%') ESCAPE '\'
          OR COALESCE(a.observacao_recepcao, '') ILIKE ('%' || v_escaped || '%') ESCAPE '\'
          OR (char_length(v_digits) = 11 AND (cl.cpf = v_digits OR cl.representante_cpf = v_digits))
      )
    ORDER BY a.chegou_em DESC
    LIMIT v_limit OFFSET v_offset;
END;
$$;

-- ---------------------------------------------------------------------------
-- 10. Permissoes das RPCs
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.buscar_clientes_ativos(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.obter_dados_sensiveis_cliente_aal2(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.obter_dados_sensiveis_lote_aal2(UUID[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finalizar_atendimento_comercial(UUID, TEXT, TEXT, TEXT[], BOOLEAN, BOOLEAN, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.devolver_atendimento_fila(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.atualizar_prioridades_atendimento(UUID, TEXT[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listar_atendimentos_dia(DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listar_carteira_clientes(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listar_historico_atendimentos(TEXT, TEXT, TEXT, UUID, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.buscar_clientes_ativos(TEXT, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.obter_dados_sensiveis_cliente_aal2(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.obter_dados_sensiveis_lote_aal2(UUID[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalizar_atendimento_comercial(UUID, TEXT, TEXT, TEXT[], BOOLEAN, BOOLEAN, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.devolver_atendimento_fila(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.atualizar_prioridades_atendimento(UUID, TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.listar_atendimentos_dia(DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.listar_carteira_clientes(TEXT, TEXT, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.listar_historico_atendimentos(TEXT, TEXT, TEXT, UUID, TEXT, INTEGER, INTEGER) TO authenticated;
