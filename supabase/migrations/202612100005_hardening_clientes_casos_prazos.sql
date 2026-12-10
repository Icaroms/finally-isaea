-- Migration 005: Hardening de clientes, casos e prazos (C1..C3, A1..A7, M1..M7)
-- Referencias: ADR-0002 e ADR-0003

-- ---------------------------------------------------------------------------
-- 1. Coluna gerada cpf_mascarado e revogacao de SELECT(cpf) para authenticated
-- ---------------------------------------------------------------------------
ALTER TABLE public.clientes
    ADD COLUMN IF NOT EXISTS cpf_mascarado TEXT
    GENERATED ALWAYS AS (
        '***.' || substr(cpf, 4, 3) || '.' || substr(cpf, 7, 3) || '-**'
    ) STORED;

REVOKE SELECT ON public.clientes FROM authenticated;
GRANT SELECT (
    id,
    nome_completo,
    cpf_mascarado,
    data_nascimento,
    telefone,
    email,
    observacoes_gerais,
    criado_em,
    atualizado_em,
    criado_por,
    excluido_em,
    excluido_por
) ON public.clientes TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Defaults seguros em criado_por e limite de payload JSONB
-- ---------------------------------------------------------------------------
ALTER TABLE public.clientes
    ALTER COLUMN criado_por SET DEFAULT private.current_colaborador_id();

ALTER TABLE public.casos_previdenciarios
    ALTER COLUMN criado_por SET DEFAULT private.current_colaborador_id();

ALTER TABLE public.prazos_eventos
    ALTER COLUMN criado_por SET DEFAULT private.current_colaborador_id();

ALTER TABLE public.casos_previdenciarios
    ADD CONSTRAINT chk_casos_atributos_extras_size
    CHECK (octet_length(atributos_extras::text) <= 16384);

-- ---------------------------------------------------------------------------
-- 3. Trigger de integridade em casos_previdenciarios (A1 + A7)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_casos_previdenciarios_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_resp_ativo BOOLEAN;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.cliente_id IS DISTINCT FROM OLD.cliente_id THEN
        RAISE EXCEPTION 'cliente_id do caso e imutavel';
    END IF;

    IF NEW.responsavel_id IS NOT NULL AND (
        TG_OP = 'INSERT' OR NEW.responsavel_id IS DISTINCT FROM OLD.responsavel_id
    ) THEN
        SELECT EXISTS (
            SELECT 1
            FROM public.colaboradores c
            WHERE c.id = NEW.responsavel_id
              AND c.status = 'ativo'
        ) INTO v_resp_ativo;

        IF NOT v_resp_ativo THEN
            RAISE EXCEPTION 'responsavel_id deve pertencer a colaborador ativo';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_casos_guard_write ON public.casos_previdenciarios;
CREATE TRIGGER trg_casos_guard_write
    BEFORE INSERT OR UPDATE ON public.casos_previdenciarios
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_casos_previdenciarios_write();

-- ---------------------------------------------------------------------------
-- 4. Correcao de validate_prazos_eventos_write (C1, A7, M2)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_prazos_eventos_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_caso_cliente_id UUID;
    v_resp_ativo BOOLEAN;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.excluido_em IS NOT NULL THEN
            RAISE EXCEPTION 'prazo excluido nao pode ser alterado';
        END IF;

        IF OLD.excluido_em IS NULL
           AND NEW.excluido_em IS NOT NULL
           AND current_setting('app.allow_soft_delete', true) = 'true' THEN
            RETURN NEW;
        END IF;

        IF NEW.caso_id IS DISTINCT FROM OLD.caso_id THEN
            RAISE EXCEPTION 'caso_id do prazo e imutavel';
        END IF;

        IF NEW.cliente_id IS DISTINCT FROM OLD.cliente_id THEN
            RAISE EXCEPTION 'cliente_id do prazo e imutavel';
        END IF;
    END IF;

    SELECT c.cliente_id
    INTO v_caso_cliente_id
    FROM public.casos_previdenciarios c
    WHERE c.id = NEW.caso_id
      AND c.excluido_em IS NULL;

    IF v_caso_cliente_id IS NULL THEN
        RAISE EXCEPTION 'caso previdenciario nao encontrado ou excluido';
    END IF;

    IF NEW.cliente_id IS DISTINCT FROM v_caso_cliente_id THEN
        RAISE EXCEPTION 'cliente_id do prazo diverge do caso informado';
    END IF;

    IF NEW.responsavel_id IS NOT NULL AND (
        TG_OP = 'INSERT' OR NEW.responsavel_id IS DISTINCT FROM OLD.responsavel_id
    ) THEN
        SELECT EXISTS (
            SELECT 1
            FROM public.colaboradores c
            WHERE c.id = NEW.responsavel_id
              AND c.status = 'ativo'
        ) INTO v_resp_ativo;

        IF NOT v_resp_ativo THEN
            RAISE EXCEPTION 'responsavel_id deve pertencer a colaborador ativo';
        END IF;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.status = 'concluido' THEN
            NEW.concluido_em := now();
        ELSE
            NEW.concluido_em := NULL;
        END IF;
    ELSE
        IF NEW.status = 'concluido' THEN
            IF OLD.status IS DISTINCT FROM 'concluido' THEN
                NEW.concluido_em := now();
            ELSE
                NEW.concluido_em := OLD.concluido_em;
            END IF;
        ELSE
            NEW.concluido_em := NULL;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Trigger transacional para sincronizar casos_previdenciarios.prazo_fatal (A2)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_caso_prazo_fatal_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caso_id UUID;
    v_next_date DATE;
BEGIN
    v_caso_id := COALESCE(NEW.caso_id, OLD.caso_id);

    SELECT MIN(p.data_limite)
    INTO v_next_date
    FROM public.prazos_eventos p
    WHERE p.caso_id = v_caso_id
      AND p.excluido_em IS NULL
      AND p.status = 'pendente';

    UPDATE public.casos_previdenciarios c
    SET prazo_fatal = v_next_date
    WHERE c.id = v_caso_id
      AND c.excluido_em IS NULL
      AND c.prazo_fatal IS DISTINCT FROM v_next_date;

    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_prazos_sync_caso_prazo_fatal ON public.prazos_eventos;
CREATE TRIGGER trg_prazos_sync_caso_prazo_fatal
    AFTER INSERT OR UPDATE OF data_limite, status, excluido_em ON public.prazos_eventos
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_caso_prazo_fatal_trigger();

-- ---------------------------------------------------------------------------
-- 6. Atualizacao das RPCs de soft delete e criacao de soft_delete_prazo
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.soft_delete_cliente(
    p_cliente_id UUID,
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
    v_rows INTEGER := 0;
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();

    IF v_actor_id IS NULL OR v_actor_papel NOT IN ('admin', 'advogado') THEN
        RAISE EXCEPTION 'permissao insuficiente para excluir cliente' USING ERRCODE = '42501';
    END IF;

    IF p_motivo IS NULL OR char_length(btrim(p_motivo)) < 3 THEN
        RAISE EXCEPTION 'motivo de exclusao obrigatorio';
    END IF;

    PERFORM set_config('app.allow_soft_delete', 'true', true);

    UPDATE public.clientes
    SET excluido_em = v_now,
        excluido_por = v_actor_id
    WHERE id = p_cliente_id
      AND excluido_em IS NULL;

    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows = 0 THEN
        PERFORM set_config('app.allow_soft_delete', 'false', true);
        RAISE EXCEPTION 'cliente nao encontrado ou ja excluido' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.prazos_eventos
    SET excluido_em = v_now,
        excluido_por = v_actor_id
    WHERE cliente_id = p_cliente_id
      AND excluido_em IS NULL;

    UPDATE public.casos_previdenciarios
    SET excluido_em = v_now,
        excluido_por = v_actor_id
    WHERE cliente_id = p_cliente_id
      AND excluido_em IS NULL;

    PERFORM set_config('app.allow_soft_delete', 'false', true);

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
        'soft_delete_cliente',
        'clientes',
        p_cliente_id,
        p_cliente_id,
        true,
        jsonb_build_object('schema_version', 1, 'motivo', btrim(p_motivo))
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.soft_delete_caso(
    p_caso_id UUID,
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
    v_cliente_id UUID;
    v_now TIMESTAMPTZ := now();
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();

    IF v_actor_id IS NULL OR v_actor_papel NOT IN ('admin', 'advogado') THEN
        RAISE EXCEPTION 'permissao insuficiente para excluir caso' USING ERRCODE = '42501';
    END IF;

    IF p_motivo IS NULL OR char_length(btrim(p_motivo)) < 3 THEN
        RAISE EXCEPTION 'motivo de exclusao obrigatorio';
    END IF;

    PERFORM set_config('app.allow_soft_delete', 'true', true);

    SELECT c.cliente_id
    INTO v_cliente_id
    FROM public.casos_previdenciarios c
    WHERE c.id = p_caso_id
      AND c.excluido_em IS NULL
    FOR UPDATE;

    IF v_cliente_id IS NULL THEN
        PERFORM set_config('app.allow_soft_delete', 'false', true);
        RAISE EXCEPTION 'caso nao encontrado ou ja excluido' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.prazos_eventos
    SET excluido_em = v_now,
        excluido_por = v_actor_id
    WHERE caso_id = p_caso_id
      AND excluido_em IS NULL;

    UPDATE public.casos_previdenciarios
    SET excluido_em = v_now,
        excluido_por = v_actor_id
    WHERE id = p_caso_id
      AND excluido_em IS NULL;

    PERFORM set_config('app.allow_soft_delete', 'false', true);

    INSERT INTO public.logs_auditoria (
        colaborador_id,
        papel_no_momento,
        acao,
        entidade,
        entidade_id,
        cliente_id,
        caso_id,
        sucesso,
        detalhes
    )
    VALUES (
        v_actor_id,
        v_actor_papel,
        'soft_delete_caso',
        'casos_previdenciarios',
        p_caso_id,
        v_cliente_id,
        p_caso_id,
        true,
        jsonb_build_object('schema_version', 1, 'motivo', btrim(p_motivo))
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.soft_delete_prazo(
    p_prazo_id UUID,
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
    v_cliente_id UUID;
    v_caso_id UUID;
    v_now TIMESTAMPTZ := now();
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();

    IF v_actor_id IS NULL OR v_actor_papel NOT IN ('admin', 'advogado') THEN
        RAISE EXCEPTION 'permissao insuficiente para excluir prazo' USING ERRCODE = '42501';
    END IF;

    IF p_motivo IS NULL OR char_length(btrim(p_motivo)) < 3 THEN
        RAISE EXCEPTION 'motivo de exclusao obrigatorio';
    END IF;

    PERFORM set_config('app.allow_soft_delete', 'true', true);

    UPDATE public.prazos_eventos
    SET excluido_em = v_now,
        excluido_por = v_actor_id
    WHERE id = p_prazo_id
      AND excluido_em IS NULL
    RETURNING cliente_id, caso_id INTO v_cliente_id, v_caso_id;

    PERFORM set_config('app.allow_soft_delete', 'false', true);

    IF v_caso_id IS NULL THEN
        RAISE EXCEPTION 'prazo nao encontrado ou ja excluido' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.logs_auditoria (
        colaborador_id,
        papel_no_momento,
        acao,
        entidade,
        entidade_id,
        cliente_id,
        caso_id,
        sucesso,
        detalhes
    )
    VALUES (
        v_actor_id,
        v_actor_papel,
        'soft_delete_prazo',
        'prazos_eventos',
        p_prazo_id,
        v_cliente_id,
        v_caso_id,
        true,
        jsonb_build_object('schema_version', 1, 'motivo', btrim(p_motivo))
    );
END;
$$;

REVOKE ALL ON FUNCTION public.soft_delete_prazo(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_prazo(UUID, TEXT) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Reforcamento de policies RLS (A3)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS clientes_insert_ativos ON public.clientes;
CREATE POLICY clientes_insert_ativos
    ON public.clientes
    FOR INSERT
    TO authenticated
    WITH CHECK (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND excluido_por IS NULL
        AND criado_por = private.current_colaborador_id()
    );

DROP POLICY IF EXISTS clientes_update_ativos ON public.clientes;
CREATE POLICY clientes_update_ativos
    ON public.clientes
    FOR UPDATE
    TO authenticated
    USING (
        private.current_colaborador_papel() IN ('admin', 'advogado', 'analista', 'atendimento')
        AND excluido_em IS NULL
    )
    WITH CHECK (
        private.current_colaborador_papel() IN ('admin', 'advogado', 'analista', 'atendimento')
        AND excluido_em IS NULL
    );

DROP POLICY IF EXISTS casos_insert_ativos ON public.casos_previdenciarios;
CREATE POLICY casos_insert_ativos
    ON public.casos_previdenciarios
    FOR INSERT
    TO authenticated
    WITH CHECK (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND excluido_por IS NULL
        AND criado_por = private.current_colaborador_id()
        AND EXISTS (
            SELECT 1
            FROM public.clientes cl
            WHERE cl.id = cliente_id
              AND cl.excluido_em IS NULL
        )
    );

DROP POLICY IF EXISTS prazos_insert_ativos ON public.prazos_eventos;
CREATE POLICY prazos_insert_ativos
    ON public.prazos_eventos
    FOR INSERT
    TO authenticated
    WITH CHECK (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND excluido_por IS NULL
        AND criado_por = private.current_colaborador_id()
        AND EXISTS (
            SELECT 1
            FROM public.casos_previdenciarios ca
            JOIN public.clientes cl ON cl.id = ca.cliente_id
            WHERE ca.id = caso_id
              AND ca.excluido_em IS NULL
              AND cl.excluido_em IS NULL
        )
    );

-- ---------------------------------------------------------------------------
-- 8. RPCs de busca paginadas no SQL sem oraculo de CPF (C2, C3, A7)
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
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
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
          OR (char_length(v_digits) = 11 AND cl.cpf = v_digits)
      )
    ORDER BY cl.nome_completo ASC
    LIMIT v_limit OFFSET v_offset;
END;
$$;

CREATE OR REPLACE FUNCTION public.buscar_casos_operacionais(
    p_q TEXT DEFAULT NULL,
    p_status TEXT DEFAULT NULL,
    p_filtro TEXT DEFAULT 'todos',
    p_data_limite_7d DATE DEFAULT NULL,
    p_limit INTEGER DEFAULT 100,
    p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
    id UUID,
    cliente_id UUID,
    cliente_nome TEXT,
    cliente_cpf_mascarado TEXT,
    titulo TEXT,
    especie_beneficio TEXT,
    esfera TEXT,
    status TEXT,
    numero_beneficio TEXT,
    protocolo_inss TEXT,
    numero_processo TEXT,
    der DATE,
    prazo_fatal DATE,
    responsavel_id UUID,
    responsavel_nome TEXT,
    responsavel_status TEXT,
    criado_em TIMESTAMPTZ,
    atualizado_em TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID := private.current_colaborador_id();
    v_q TEXT := NULLIF(btrim(COALESCE(p_q, '')), '');
    v_digits TEXT := regexp_replace(COALESCE(p_q, ''), '\D', '', 'g');
    v_escaped TEXT;
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200);
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
    v_limite_7d DATE := COALESCE(
        p_data_limite_7d,
        ((now() AT TIME ZONE 'America/Sao_Paulo')::date + 7)
    );
BEGIN
    IF v_actor_id IS NULL THEN
        RETURN;
    END IF;

    IF v_q IS NOT NULL THEN
        v_escaped := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
    END IF;

    RETURN QUERY
    SELECT
        ca.id,
        ca.cliente_id,
        cl.nome_completo AS cliente_nome,
        cl.cpf_mascarado AS cliente_cpf_mascarado,
        ca.titulo,
        ca.especie_beneficio,
        ca.esfera,
        ca.status,
        ca.numero_beneficio,
        ca.protocolo_inss,
        ca.numero_processo,
        ca.der,
        ca.prazo_fatal,
        ca.responsavel_id,
        co.nome_completo AS responsavel_nome,
        co.status AS responsavel_status,
        ca.criado_em,
        ca.atualizado_em
    FROM public.casos_previdenciarios ca
    JOIN public.clientes cl
      ON cl.id = ca.cliente_id
     AND cl.excluido_em IS NULL
    LEFT JOIN public.colaboradores co
      ON co.id = ca.responsavel_id
    WHERE ca.excluido_em IS NULL
      AND (p_status IS NULL OR ca.status = p_status)
      AND (
          COALESCE(p_filtro, 'todos') = 'todos'
          OR (p_filtro = 'meus_casos' AND ca.responsavel_id = v_actor_id)
          OR (p_filtro = 'em_exigencia' AND ca.status = 'em_exigencia')
          OR (
              p_filtro = 'vencendo_7d'
              AND ca.prazo_fatal IS NOT NULL
              AND ca.prazo_fatal <= v_limite_7d
              AND ca.status NOT IN ('concedido', 'arquivado')
          )
      )
      AND (
          v_q IS NULL
          OR cl.nome_completo ILIKE ('%' || v_escaped || '%') ESCAPE '\'
          OR ca.titulo ILIKE ('%' || v_escaped || '%') ESCAPE '\'
          OR COALESCE(ca.numero_beneficio, '') ILIKE ('%' || v_escaped || '%') ESCAPE '\'
          OR (char_length(v_digits) = 11 AND cl.cpf = v_digits)
      )
    ORDER BY ca.prazo_fatal ASC NULLS LAST, ca.atualizado_em DESC
    LIMIT v_limit OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.buscar_clientes_ativos(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.buscar_casos_operacionais(TEXT, TEXT, TEXT, DATE, INTEGER, INTEGER) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.buscar_clientes_ativos(TEXT, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.buscar_casos_operacionais(TEXT, TEXT, TEXT, DATE, INTEGER, INTEGER) TO authenticated;
