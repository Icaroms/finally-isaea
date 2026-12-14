-- Migration 013: Encerramento automatico de filas de dias anteriores + Cofre isolado de dados sensiveis (CPF + Senha Gov.br com MFA aal2)

-- ---------------------------------------------------------------------------
-- 1. Limpeza de registros abertos de dias anteriores e RPC por cliente_id
-- ---------------------------------------------------------------------------
DO $$
BEGIN
    PERFORM set_config('app.allow_atendimento_transition', 'true', true);

    UPDATE public.atendimentos_recepcao
    SET status = 'cancelado',
        encerrado_automaticamente = true,
        finalizou_atendimento_em = now(),
        resumo_atendimento = COALESCE(
            resumo_atendimento,
            'Encerrado automaticamente na virada do dia'
        )
    WHERE excluido_em IS NULL
      AND status IN ('aguardando', 'em_atendimento')
      AND (chegou_em AT TIME ZONE 'America/Sao_Paulo')::date < (now() AT TIME ZONE 'America/Sao_Paulo')::date;

    PERFORM set_config('app.allow_atendimento_transition', 'false', true);
END $$;

CREATE OR REPLACE FUNCTION public.encerrar_atendimentos_anteriores_cliente(
    p_cliente_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID;
    v_rows INTEGER := 0;
    v_hoje_sp DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
    v_actor_id := private.current_colaborador_id();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'colaborador inativo ou nao autenticado' USING ERRCODE = '42501';
    END IF;

    PERFORM set_config('app.allow_atendimento_transition', 'true', true);

    UPDATE public.atendimentos_recepcao
    SET status = 'cancelado',
        encerrado_automaticamente = true,
        finalizou_atendimento_em = now(),
        resumo_atendimento = COALESCE(
            resumo_atendimento,
            'Encerrado automaticamente na virada do dia'
        )
    WHERE cliente_id = p_cliente_id
      AND excluido_em IS NULL
      AND status IN ('aguardando', 'em_atendimento')
      AND (chegou_em AT TIME ZONE 'America/Sao_Paulo')::date < v_hoje_sp;

    GET DIAGNOSTICS v_rows = ROW_COUNT;

    PERFORM set_config('app.allow_atendimento_transition', 'false', true);

    RETURN v_rows;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Cofre isolado public.clientes_cofre (AES-256-GCM no BFF + MFA aal2)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clientes_cofre (
    cliente_id UUID PRIMARY KEY REFERENCES public.clientes(id) ON DELETE RESTRICT,
    senha_gov_ciphertext TEXT NOT NULL CHECK (char_length(senha_gov_ciphertext) BETWEEN 1 AND 2048),
    senha_gov_iv TEXT NOT NULL CHECK (char_length(senha_gov_iv) BETWEEN 12 AND 128),
    senha_gov_auth_tag TEXT NOT NULL CHECK (char_length(senha_gov_auth_tag) BETWEEN 16 AND 128),
    key_version SMALLINT NOT NULL DEFAULT 1 CHECK (key_version >= 1),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_por UUID NOT NULL REFERENCES public.colaboradores(id) ON DELETE RESTRICT
);

REVOKE ALL ON public.clientes_cofre FROM PUBLIC, anon, authenticated;

ALTER TABLE public.clientes_cofre ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clientes_cofre FORCE ROW LEVEL SECURITY;

-- RPC bloqueante para revelar CPF completo (e ciphertext da Senha Gov.br para admin/advogado/analista) SOMENTE com MFA aal2
CREATE OR REPLACE FUNCTION public.obter_dados_sensiveis_cliente_aal2(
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
    key_version SMALLINT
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

    SELECT cl.cpf
    INTO v_cpf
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
        'revelar_dados_sensiveis_cliente',
        'clientes',
        p_cliente_id,
        p_cliente_id,
        true,
        jsonb_build_object(
            'schema_version', 1,
            'aal', 'aal2',
            'acesso_senha_gov', (v_pode_gov AND v_cf.cliente_id IS NOT NULL)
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
        CASE WHEN v_pode_gov THEN v_cf.key_version ELSE NULL END;
END;
$$;

CREATE OR REPLACE FUNCTION public.salvar_senha_gov_cliente_aal2(
    p_cliente_id UUID,
    p_ciphertext TEXT,
    p_iv TEXT,
    p_auth_tag TEXT,
    p_key_version SMALLINT DEFAULT 1
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_papel TEXT;
    v_aal TEXT;
    v_exists BOOLEAN;
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();
    v_aal := COALESCE(auth.jwt() ->> 'aal', '');

    IF v_actor_id IS NULL OR v_actor_papel NOT IN ('admin', 'advogado', 'analista') THEN
        RAISE EXCEPTION 'permissao insuficiente para salvar senha Gov.br' USING ERRCODE = '42501';
    END IF;

    IF v_aal <> 'aal2' THEN
        RAISE EXCEPTION 'verificacao MFA (aal2) obrigatoria para salvar senha Gov.br' USING ERRCODE = '42501';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.clientes cl
        WHERE cl.id = p_cliente_id
          AND cl.excluido_em IS NULL
    ) INTO v_exists;

    IF NOT v_exists THEN
        RAISE EXCEPTION 'cliente nao encontrado ou excluido' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.clientes_cofre (
        cliente_id,
        senha_gov_ciphertext,
        senha_gov_iv,
        senha_gov_auth_tag,
        key_version,
        atualizado_em,
        atualizado_por
    )
    VALUES (
        p_cliente_id,
        p_ciphertext,
        p_iv,
        p_auth_tag,
        COALESCE(p_key_version, 1),
        now(),
        v_actor_id
    )
    ON CONFLICT (cliente_id) DO UPDATE
    SET senha_gov_ciphertext = EXCLUDED.senha_gov_ciphertext,
        senha_gov_iv = EXCLUDED.senha_gov_iv,
        senha_gov_auth_tag = EXCLUDED.senha_gov_auth_tag,
        key_version = EXCLUDED.key_version,
        atualizado_em = now(),
        atualizado_por = v_actor_id;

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
        'atualizar_senha_gov_cliente',
        'clientes_cofre',
        p_cliente_id,
        p_cliente_id,
        true,
        jsonb_build_object('schema_version', 1, 'key_version', COALESCE(p_key_version, 1))
    );
END;
$$;

-- Atualiza listar_carteira_clientes para expor apenas o booleano possui_senha_gov (nunca segredos)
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
        pc.atualizado_em
    FROM page_clientes pc
    ORDER BY pc.nome_completo ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.encerrar_atendimentos_anteriores_cliente(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.obter_dados_sensiveis_cliente_aal2(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.salvar_senha_gov_cliente_aal2(UUID, TEXT, TEXT, TEXT, SMALLINT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listar_carteira_clientes(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.encerrar_atendimentos_anteriores_cliente(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.obter_dados_sensiveis_cliente_aal2(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.salvar_senha_gov_cliente_aal2(UUID, TEXT, TEXT, TEXT, SMALLINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.listar_carteira_clientes(TEXT, TEXT, INTEGER, INTEGER) TO authenticated;
