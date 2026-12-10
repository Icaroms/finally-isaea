-- Migration 001: Fundacao de Identidade, Controle de Acesso (RLS) e Auditoria Imutavel
-- Referencias: ADR-0002 e ADR-0003

-- ---------------------------------------------------------------------------
-- 1. Funcao generica de timestamp de atualizacao
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_atualizado_em()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.atualizado_em := now();
    RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Tabela de Colaboradores (Equipe Interna)
-- ---------------------------------------------------------------------------
CREATE TABLE public.colaboradores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE RESTRICT,
    nome_completo TEXT NOT NULL CHECK (char_length(btrim(nome_completo)) >= 3),
    email TEXT NOT NULL UNIQUE CHECK (email = lower(btrim(email)) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    papel TEXT NOT NULL CHECK (papel IN ('admin', 'advogado', 'analista', 'atendimento', 'estagiario')),
    status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'inativo')),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    criado_por UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    desativado_em TIMESTAMPTZ,
    desativado_por UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    CONSTRAINT chk_colaboradores_desativacao_consistente CHECK (
        (status = 'ativo' AND desativado_em IS NULL AND desativado_por IS NULL)
        OR (status = 'inativo' AND desativado_em IS NOT NULL AND desativado_por IS NOT NULL)
    )
);

CREATE INDEX idx_colaboradores_status
    ON public.colaboradores (status);

CREATE INDEX idx_colaboradores_papel_ativo
    ON public.colaboradores (papel)
    WHERE status = 'ativo';

CREATE TRIGGER trg_colaboradores_set_atualizado_em
    BEFORE UPDATE ON public.colaboradores
    FOR EACH ROW
    EXECUTE FUNCTION public.set_atualizado_em();

CREATE OR REPLACE FUNCTION public.guard_colaboradores_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_outros_admins_ativos INTEGER;
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
        RAISE EXCEPTION 'id de colaborador e imutavel';
    END IF;

    IF NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
        RAISE EXCEPTION 'auth_user_id de colaborador e imutavel';
    END IF;

    IF NEW.criado_em IS DISTINCT FROM OLD.criado_em THEN
        RAISE EXCEPTION 'criado_em de colaborador e imutavel';
    END IF;

    IF NEW.criado_por IS DISTINCT FROM OLD.criado_por THEN
        RAISE EXCEPTION 'criado_por de colaborador e imutavel';
    END IF;

    IF OLD.papel = 'admin'
       AND OLD.status = 'ativo'
       AND (NEW.papel <> 'admin' OR NEW.status <> 'ativo') THEN
        SELECT count(*)::integer
        INTO v_outros_admins_ativos
        FROM public.colaboradores c
        WHERE c.papel = 'admin'
          AND c.status = 'ativo'
          AND c.id <> OLD.id;

        IF v_outros_admins_ativos = 0 THEN
            RAISE EXCEPTION 'cannot deactivate or demote the last active admin';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_colaboradores_guard_update
    BEFORE UPDATE ON public.colaboradores
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_colaboradores_update();

-- ---------------------------------------------------------------------------
-- 3. Funcoes Helper de Identidade e Autorizacao (Desacopladas e Sem Recursao)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_colaborador_id()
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

CREATE OR REPLACE FUNCTION public.is_active_colaborador()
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

CREATE OR REPLACE FUNCTION public.current_colaborador_papel()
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
    WHERE public.is_active_colaborador()
      AND c.status = 'ativo'
    ORDER BY c.nome_completo ASC;
$$;

REVOKE ALL ON FUNCTION public.current_colaborador_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_active_colaborador() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_colaborador_papel() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.listar_colaboradores_ativos_resumo() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.current_colaborador_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_colaborador() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_colaborador_papel() TO authenticated;
GRANT EXECUTE ON FUNCTION public.listar_colaboradores_ativos_resumo() TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Tabela de Logs de Auditoria (Append-Only / LGPD)
-- ---------------------------------------------------------------------------
CREATE TABLE public.logs_auditoria (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    colaborador_id UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    papel_no_momento TEXT CHECK (
        papel_no_momento IS NULL
        OR papel_no_momento IN ('admin', 'advogado', 'analista', 'atendimento', 'estagiario', 'sistema')
    ),
    acao TEXT NOT NULL CHECK (char_length(btrim(acao)) > 0),
    entidade TEXT NOT NULL CHECK (char_length(btrim(entidade)) > 0),
    entidade_id UUID,
    cliente_id UUID,
    caso_id UUID,
    sucesso BOOLEAN NOT NULL,
    detalhes JSONB NOT NULL DEFAULT '{"schema_version":1}'::jsonb CHECK (
        jsonb_typeof(detalhes) = 'object'
        AND (detalhes ? 'schema_version')
        AND (detalhes ->> 'schema_version') ~ '^[1-9][0-9]*$'
    ),
    endereco_ip INET,
    user_agent TEXT,
    request_id UUID,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_logs_auditoria_criado_em_desc
    ON public.logs_auditoria (criado_em DESC);

CREATE INDEX idx_logs_auditoria_colaborador_id
    ON public.logs_auditoria (colaborador_id, criado_em DESC);

CREATE INDEX idx_logs_auditoria_cliente_id
    ON public.logs_auditoria (cliente_id, criado_em DESC)
    WHERE cliente_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.enforce_logs_auditoria_insert_defaults()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.criado_em := now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_logs_auditoria_insert_defaults
    BEFORE INSERT ON public.logs_auditoria
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_logs_auditoria_insert_defaults();

CREATE OR REPLACE FUNCTION public.prevent_logs_auditoria_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    RAISE EXCEPTION 'logs_auditoria is append-only';
END;
$$;

CREATE TRIGGER trg_logs_auditoria_immutable_row
    BEFORE UPDATE OR DELETE ON public.logs_auditoria
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_logs_auditoria_mutation();

CREATE TRIGGER trg_logs_auditoria_immutable_truncate
    BEFORE TRUNCATE ON public.logs_auditoria
    FOR EACH STATEMENT
    EXECUTE FUNCTION public.prevent_logs_auditoria_mutation();

CREATE OR REPLACE FUNCTION public.registrar_auditoria(
    p_acao TEXT,
    p_entidade TEXT,
    p_entidade_id UUID DEFAULT NULL,
    p_cliente_id UUID DEFAULT NULL,
    p_caso_id UUID DEFAULT NULL,
    p_sucesso BOOLEAN DEFAULT true,
    p_detalhes JSONB DEFAULT '{"schema_version":1}'::jsonb,
    p_endereco_ip INET DEFAULT NULL,
    p_user_agent TEXT DEFAULT NULL,
    p_request_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_auth_uid UUID;
    v_colaborador_id UUID;
    v_papel TEXT;
    v_status TEXT;
    v_log_id UUID;
BEGIN
    v_auth_uid := auth.uid();
    IF v_auth_uid IS NULL THEN
        RAISE EXCEPTION 'authentication required for audit logging' USING ERRCODE = '42501';
    END IF;

    SELECT c.id, c.papel, c.status
    INTO v_colaborador_id, v_papel, v_status
    FROM public.colaboradores c
    WHERE c.auth_user_id = v_auth_uid
    LIMIT 1;

    IF (v_colaborador_id IS NULL OR v_status <> 'ativo') AND COALESCE(p_sucesso, true) = true THEN
        RAISE EXCEPTION 'inactive or unmapped user cannot record successful audit event' USING ERRCODE = '42501';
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
        detalhes,
        endereco_ip,
        user_agent,
        request_id
    )
    VALUES (
        v_colaborador_id,
        v_papel,
        p_acao,
        p_entidade,
        p_entidade_id,
        p_cliente_id,
        p_caso_id,
        COALESCE(p_sucesso, true),
        COALESCE(p_detalhes, '{"schema_version":1}'::jsonb),
        p_endereco_ip,
        p_user_agent,
        p_request_id
    )
    RETURNING id INTO v_log_id;

    RETURN v_log_id;
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_auditoria(TEXT, TEXT, UUID, UUID, UUID, BOOLEAN, JSONB, INET, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_auditoria(TEXT, TEXT, UUID, UUID, UUID, BOOLEAN, JSONB, INET, TEXT, UUID) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Privilegios de Tabela e Row Level Security (RLS)
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.colaboradores FROM PUBLIC, anon;
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.colaboradores FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.colaboradores TO authenticated;

REVOKE ALL ON public.logs_auditoria FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.logs_auditoria FROM authenticated;
GRANT SELECT ON public.logs_auditoria TO authenticated;

ALTER TABLE public.colaboradores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.colaboradores FORCE ROW LEVEL SECURITY;

ALTER TABLE public.logs_auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logs_auditoria FORCE ROW LEVEL SECURITY;

-- Politicas: colaboradores
CREATE POLICY colaboradores_select_self_or_admin
    ON public.colaboradores
    FOR SELECT
    TO authenticated
    USING (
        public.is_active_colaborador()
        AND (
            auth_user_id = auth.uid()
            OR (
                public.current_colaborador_papel() = 'admin'
                AND (auth.jwt() ->> 'aal') = 'aal2'
            )
        )
    );

CREATE POLICY colaboradores_insert_admin
    ON public.colaboradores
    FOR INSERT
    TO authenticated
    WITH CHECK (
        public.current_colaborador_papel() = 'admin'
        AND (auth.jwt() ->> 'aal') = 'aal2'
    );

CREATE POLICY colaboradores_update_admin
    ON public.colaboradores
    FOR UPDATE
    TO authenticated
    USING (
        public.current_colaborador_papel() = 'admin'
        AND (auth.jwt() ->> 'aal') = 'aal2'
    )
    WITH CHECK (
        public.current_colaborador_papel() = 'admin'
        AND (auth.jwt() ->> 'aal') = 'aal2'
    );

-- Politicas: logs_auditoria
CREATE POLICY logs_auditoria_select_admin
    ON public.logs_auditoria
    FOR SELECT
    TO authenticated
    USING (
        public.current_colaborador_papel() = 'admin'
        AND (auth.jwt() ->> 'aal') = 'aal2'
    );
