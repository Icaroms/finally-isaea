-- Migration 012: Cargos operacionais configuraveis, redirecionamento direto de fila e assinatura de contrato/procuracao

-- ---------------------------------------------------------------------------
-- 1. Catalogo public.cargos_escritorio (separado do papel RBAC)
-- ---------------------------------------------------------------------------
CREATE TABLE public.cargos_escritorio (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nome TEXT NOT NULL CHECK (char_length(btrim(nome)) BETWEEN 2 AND 80),
    mesa_padrao TEXT CHECK (
        mesa_padrao IS NULL
        OR mesa_padrao IN ('consultor', 'administradora_principal', 'consultor_juridico')
    ),
    ativo BOOLEAN NOT NULL DEFAULT true,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    criado_por UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX uq_cargos_escritorio_nome_ativo
    ON public.cargos_escritorio (lower(btrim(nome)))
    WHERE ativo = true;

CREATE TRIGGER trg_cargos_set_atualizado_em
    BEFORE UPDATE ON public.cargos_escritorio
    FOR EACH ROW
    EXECUTE FUNCTION public.set_atualizado_em();

REVOKE ALL ON public.cargos_escritorio FROM PUBLIC, anon;
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.cargos_escritorio FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.cargos_escritorio TO authenticated;

ALTER TABLE public.cargos_escritorio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cargos_escritorio FORCE ROW LEVEL SECURITY;

CREATE POLICY cargos_select_ativos
    ON public.cargos_escritorio
    FOR SELECT
    TO authenticated
    USING (private.is_active_colaborador());

CREATE POLICY cargos_insert_admin
    ON public.cargos_escritorio
    FOR INSERT
    TO authenticated
    WITH CHECK (private.current_colaborador_papel() = 'admin');

CREATE POLICY cargos_update_admin
    ON public.cargos_escritorio
    FOR UPDATE
    TO authenticated
    USING (private.current_colaborador_papel() = 'admin')
    WITH CHECK (private.current_colaborador_papel() = 'admin');

-- Seed inicial de cargos operacionais
INSERT INTO public.cargos_escritorio (nome, mesa_padrao)
VALUES
    ('Consultor Previdenciario', 'consultor'),
    ('Auxiliar Judiciario', 'consultor'),
    ('Administradora Principal', 'administradora_principal'),
    ('Consultor Juridico', 'consultor_juridico'),
    ('Recepcionista', NULL)
ON CONFLICT DO NOTHING;

-- Vinculo opcional do colaborador ao cargo operacional
ALTER TABLE public.colaboradores
    ADD COLUMN IF NOT EXISTS cargo_funcao_id UUID REFERENCES public.cargos_escritorio(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_colaboradores_cargo_funcao
    ON public.colaboradores (cargo_funcao_id)
    WHERE cargo_funcao_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. Assinatura de Contrato e Procuracao em public.clientes (2 flags independentes)
-- ---------------------------------------------------------------------------
ALTER TABLE public.clientes
    ADD COLUMN IF NOT EXISTS contrato_assinado BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS contrato_assinado_em TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS procuracao_assinada BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS procuracao_assinada_em TIMESTAMPTZ;

ALTER TABLE public.clientes
    ADD CONSTRAINT chk_clientes_contrato_assinado CHECK (
        (contrato_assinado = false AND contrato_assinado_em IS NULL)
        OR (contrato_assinado = true AND contrato_assinado_em IS NOT NULL)
    ),
    ADD CONSTRAINT chk_clientes_procuracao_assinada CHECK (
        (procuracao_assinada = false AND procuracao_assinada_em IS NULL)
        OR (procuracao_assinada = true AND procuracao_assinada_em IS NOT NULL)
    );

-- GRANT SELECT estritamente por coluna (preservando cpf revogado!)
GRANT SELECT (
    contrato_assinado,
    contrato_assinado_em,
    procuracao_assinada,
    procuracao_assinada_em
) ON public.clientes TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Colaborador alvo opcional em public.atendimentos_recepcao + RPC de redirecionamento
-- ---------------------------------------------------------------------------
ALTER TABLE public.atendimentos_recepcao
    ADD COLUMN IF NOT EXISTS atendente_alvo_id UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_atendimentos_alvo_ativo
    ON public.atendimentos_recepcao (atendente_alvo_id)
    WHERE excluido_em IS NULL AND atendente_alvo_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.redirecionar_atendimento_aguardando(
    p_atendimento_id UUID,
    p_nova_mesa TEXT,
    p_atendente_alvo_id UUID DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    mesa_destino TEXT,
    atendente_alvo_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_papel TEXT;
    v_row public.atendimentos_recepcao%ROWTYPE;
    v_alvo_ativo BOOLEAN;
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();

    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'colaborador inativo ou nao autenticado' USING ERRCODE = '42501';
    END IF;

    IF p_nova_mesa IS NULL
       OR p_nova_mesa NOT IN ('consultor', 'administradora_principal', 'consultor_juridico') THEN
        RAISE EXCEPTION 'mesa de destino invalida';
    END IF;

    IF p_atendente_alvo_id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1
            FROM public.colaboradores c
            WHERE c.id = p_atendente_alvo_id
              AND c.status = 'ativo'
        ) INTO v_alvo_ativo;

        IF NOT v_alvo_ativo THEN
            RAISE EXCEPTION 'colaborador de destino nao encontrado ou inativo';
        END IF;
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

    IF v_row.status <> 'aguardando' THEN
        RAISE EXCEPTION 'somente atendimentos aguardando podem ser redirecionados' USING ERRCODE = 'P0001';
    END IF;

    IF p_nova_mesa IS NOT DISTINCT FROM v_row.mesa_destino
       AND p_atendente_alvo_id IS NOT DISTINCT FROM v_row.atendente_alvo_id THEN
        RAISE EXCEPTION 'selecione outra mesa ou colaborador para redirecionar';
    END IF;

    PERFORM set_config('app.allow_atendimento_transition', 'true', true);

    UPDATE public.atendimentos_recepcao
    SET mesa_destino = p_nova_mesa,
        atendente_alvo_id = p_atendente_alvo_id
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
        'redirecionar_atendimento_aguardando',
        'atendimentos_recepcao',
        v_row.id,
        v_row.cliente_id,
        true,
        jsonb_build_object(
            'schema_version', 1,
            'mesa_anterior', v_row.mesa_destino,
            'mesa_nova', p_nova_mesa,
            'atendente_alvo_id', p_atendente_alvo_id
        )
    );

    RETURN QUERY
    SELECT v_row.id, p_nova_mesa, p_atendente_alvo_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Atualizar finalizar_atendimento_comercial (sem overload) com Contrato e Procuracao
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.finalizar_atendimento_comercial(UUID, TEXT, TEXT, TEXT[]);
CREATE FUNCTION public.finalizar_atendimento_comercial(
    p_atendimento_id UUID,
    p_resumo TEXT DEFAULT NULL,
    p_encaminhar_mesa TEXT DEFAULT NULL,
    p_beneficios_avaliados TEXT[] DEFAULT NULL,
    p_contrato_assinado BOOLEAN DEFAULT NULL,
    p_procuracao_assinada BOOLEAN DEFAULT NULL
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
        beneficio_foco = COALESCE(v_bens[1], beneficio_foco),
        finalizou_atendimento_em = v_now
    WHERE public.atendimentos_recepcao.id = p_atendimento_id;

    PERFORM set_config('app.allow_atendimento_transition', 'false', true);

    IF (v_bens IS NOT NULL AND array_length(v_bens, 1) > 0)
       OR p_contrato_assinado IS NOT NULL
       OR p_procuracao_assinada IS NOT NULL THEN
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
            'beneficios_avaliados', COALESCE(v_bens, '{}'::text[]),
            'contrato_assinado', p_contrato_assinado,
            'procuracao_assinada', p_procuracao_assinada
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
-- 5. Atualizar listar_atendimentos_dia e listar_carteira_clientes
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
    server_now TIMESTAMPTZ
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
        v_now AS server_now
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
            cl.contrato_assinado,
            cl.contrato_assinado_em,
            cl.procuracao_assinada,
            cl.procuracao_assinada_em,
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
        pc.contrato_assinado,
        pc.contrato_assinado_em,
        pc.procuracao_assinada,
        pc.procuracao_assinada_em,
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

-- RPC leve para listar colaboradores ativos com cargo e mesa padrao (usada no popover de redirecionamento)
CREATE OR REPLACE FUNCTION public.listar_atendentes_ativos()
RETURNS TABLE (
    id UUID,
    nome_completo TEXT,
    papel TEXT,
    cargo_id UUID,
    cargo_nome TEXT,
    mesa_padrao TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT private.is_active_colaborador() THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        co.id,
        co.nome_completo,
        co.papel,
        cg.id AS cargo_id,
        cg.nome AS cargo_nome,
        cg.mesa_padrao
    FROM public.colaboradores co
    LEFT JOIN public.cargos_escritorio cg
      ON cg.id = co.cargo_funcao_id
     AND cg.ativo = true
    WHERE co.status = 'ativo'
    ORDER BY co.nome_completo ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.redirecionar_atendimento_aguardando(UUID, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finalizar_atendimento_comercial(UUID, TEXT, TEXT, TEXT[], BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listar_atendimentos_dia(DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listar_carteira_clientes(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listar_atendentes_ativos() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.redirecionar_atendimento_aguardando(UUID, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalizar_atendimento_comercial(UUID, TEXT, TEXT, TEXT[], BOOLEAN, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.listar_atendimentos_dia(DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.listar_carteira_clientes(TEXT, TEXT, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.listar_atendentes_ativos() TO authenticated;
