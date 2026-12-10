-- Migration 004: Nucleo Previdenciario (clientes 1:N casos_previdenciarios, prazos_eventos, soft-delete RPC e RLS)
-- Referencias: ADR-0002 e ADR-0003

-- ---------------------------------------------------------------------------
-- 1. Triggers genericas de integridade e protecao de soft delete
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_soft_delete_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
        RAISE EXCEPTION 'id e imutavel';
    END IF;

    IF NEW.criado_em IS DISTINCT FROM OLD.criado_em THEN
        RAISE EXCEPTION 'criado_em e imutavel';
    END IF;

    IF NEW.criado_por IS DISTINCT FROM OLD.criado_por THEN
        RAISE EXCEPTION 'criado_por e imutavel';
    END IF;

    IF (NEW.excluido_em IS DISTINCT FROM OLD.excluido_em OR NEW.excluido_por IS DISTINCT FROM OLD.excluido_por)
       AND current_setting('app.allow_soft_delete', true) IS DISTINCT FROM 'true' THEN
        RAISE EXCEPTION 'exclusao logica permitida apenas via RPC controlada' USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Tabela public.clientes (Pessoa Fisica / Dossie Unico por CPF Ativo)
-- ---------------------------------------------------------------------------
CREATE TABLE public.clientes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nome_completo TEXT NOT NULL CHECK (char_length(btrim(nome_completo)) >= 3),
    cpf CHAR(11) NOT NULL CHECK (cpf ~ '^[0-9]{11}$'),
    data_nascimento DATE,
    telefone TEXT,
    email TEXT CHECK (
        email IS NULL
        OR (email = lower(btrim(email)) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
    ),
    observacoes_gerais TEXT,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    criado_por UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    excluido_em TIMESTAMPTZ,
    excluido_por UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    CONSTRAINT chk_clientes_soft_delete CHECK (
        (excluido_em IS NULL AND excluido_por IS NULL)
        OR (excluido_em IS NOT NULL AND excluido_por IS NOT NULL)
    )
);

CREATE UNIQUE INDEX uq_clientes_cpf_ativo
    ON public.clientes (cpf)
    WHERE excluido_em IS NULL;

CREATE INDEX idx_clientes_nome_ativo
    ON public.clientes (nome_completo)
    WHERE excluido_em IS NULL;

CREATE TRIGGER trg_clientes_set_atualizado_em
    BEFORE UPDATE ON public.clientes
    FOR EACH ROW
    EXECUTE FUNCTION public.set_atualizado_em();

CREATE TRIGGER trg_clientes_guard_update
    BEFORE UPDATE ON public.clientes
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_soft_delete_columns();

-- ---------------------------------------------------------------------------
-- 3. Tabela public.casos_previdenciarios (1:N com clientes)
-- ---------------------------------------------------------------------------
CREATE TABLE public.casos_previdenciarios (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cliente_id UUID NOT NULL REFERENCES public.clientes(id) ON DELETE RESTRICT,
    titulo TEXT NOT NULL CHECK (char_length(btrim(titulo)) >= 3),
    especie_beneficio TEXT NOT NULL CHECK (
        especie_beneficio IN (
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
    ),
    esfera TEXT NOT NULL CHECK (
        esfera IN ('administrativo_inss', 'recursal_crps', 'judicial')
    ),
    status TEXT NOT NULL DEFAULT 'triagem' CHECK (
        status IN (
            'triagem',
            'aguardando_documentos',
            'em_analise',
            'protocolado_inss',
            'em_exigencia',
            'aguardando_pericia',
            'concedido',
            'indeferido_recurso',
            'arquivado'
        )
    ),
    numero_beneficio TEXT,
    protocolo_inss TEXT,
    numero_processo TEXT,
    der DATE,
    prazo_fatal DATE,
    responsavel_id UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    atributos_extras JSONB NOT NULL DEFAULT '{"schema_version":1}'::jsonb CHECK (
        jsonb_typeof(atributos_extras) = 'object'
        AND (atributos_extras ? 'schema_version')
        AND (atributos_extras ->> 'schema_version') ~ '^[1-9][0-9]*$'
    ),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    criado_por UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    excluido_em TIMESTAMPTZ,
    excluido_por UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    CONSTRAINT chk_casos_soft_delete CHECK (
        (excluido_em IS NULL AND excluido_por IS NULL)
        OR (excluido_em IS NOT NULL AND excluido_por IS NOT NULL)
    )
);

CREATE INDEX idx_casos_cliente_ativo
    ON public.casos_previdenciarios (cliente_id)
    WHERE excluido_em IS NULL;

CREATE INDEX idx_casos_status_ativo
    ON public.casos_previdenciarios (status)
    WHERE excluido_em IS NULL;

CREATE INDEX idx_casos_responsavel_ativo
    ON public.casos_previdenciarios (responsavel_id)
    WHERE excluido_em IS NULL;

CREATE INDEX idx_casos_prazo_fatal_ativo
    ON public.casos_previdenciarios (prazo_fatal)
    WHERE excluido_em IS NULL AND prazo_fatal IS NOT NULL;

CREATE INDEX idx_casos_nb_ativo
    ON public.casos_previdenciarios (numero_beneficio)
    WHERE excluido_em IS NULL AND numero_beneficio IS NOT NULL;

CREATE TRIGGER trg_casos_set_atualizado_em
    BEFORE UPDATE ON public.casos_previdenciarios
    FOR EACH ROW
    EXECUTE FUNCTION public.set_atualizado_em();

CREATE TRIGGER trg_casos_guard_update
    BEFORE UPDATE ON public.casos_previdenciarios
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_soft_delete_columns();

-- ---------------------------------------------------------------------------
-- 4. Tabela public.prazos_eventos (Exigencias INSS, Pericias e Audiencias)
-- ---------------------------------------------------------------------------
CREATE TABLE public.prazos_eventos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    caso_id UUID NOT NULL REFERENCES public.casos_previdenciarios(id) ON DELETE RESTRICT,
    cliente_id UUID NOT NULL REFERENCES public.clientes(id) ON DELETE RESTRICT,
    tipo TEXT NOT NULL CHECK (
        tipo IN (
            'exigencia_inss',
            'pericia_medica',
            'avaliacao_social',
            'audiencia',
            'prazo_recursal',
            'outro'
        )
    ),
    titulo TEXT NOT NULL CHECK (char_length(btrim(titulo)) >= 3),
    descricao TEXT,
    data_limite DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'pendente' CHECK (
        status IN ('pendente', 'concluido', 'cancelado')
    ),
    responsavel_id UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    concluido_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    criado_por UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    excluido_em TIMESTAMPTZ,
    excluido_por UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    CONSTRAINT chk_prazos_soft_delete CHECK (
        (excluido_em IS NULL AND excluido_por IS NULL)
        OR (excluido_em IS NOT NULL AND excluido_por IS NOT NULL)
    )
);

CREATE INDEX idx_prazos_caso_ativo
    ON public.prazos_eventos (caso_id, data_limite ASC)
    WHERE excluido_em IS NULL;

CREATE INDEX idx_prazos_pendentes_data
    ON public.prazos_eventos (data_limite ASC)
    WHERE excluido_em IS NULL AND status = 'pendente';

CREATE OR REPLACE FUNCTION public.validate_prazos_eventos_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_caso_cliente_id UUID;
BEGIN
    IF TG_OP = 'UPDATE' THEN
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

    IF NEW.status = 'concluido' AND NEW.concluido_em IS NULL THEN
        NEW.concluido_em := now();
    ELSIF NEW.status <> 'concluido' THEN
        NEW.concluido_em := NULL;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_prazos_validate_write
    BEFORE INSERT OR UPDATE ON public.prazos_eventos
    FOR EACH ROW
    EXECUTE FUNCTION public.validate_prazos_eventos_write();

CREATE TRIGGER trg_prazos_set_atualizado_em
    BEFORE UPDATE ON public.prazos_eventos
    FOR EACH ROW
    EXECUTE FUNCTION public.set_atualizado_em();

CREATE TRIGGER trg_prazos_guard_update
    BEFORE UPDATE ON public.prazos_eventos
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_soft_delete_columns();

-- ---------------------------------------------------------------------------
-- 5. RPCs Transacionais de Soft Delete (Apenas admin/advogado + Auditoria)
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
        RAISE EXCEPTION 'cliente nao encontrado ou ja excluido';
    END IF;

    UPDATE public.casos_previdenciarios
    SET excluido_em = v_now,
        excluido_por = v_actor_id
    WHERE cliente_id = p_cliente_id
      AND excluido_em IS NULL;

    UPDATE public.prazos_eventos
    SET excluido_em = v_now,
        excluido_por = v_actor_id
    WHERE cliente_id = p_cliente_id
      AND excluido_em IS NULL;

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

    UPDATE public.casos_previdenciarios
    SET excluido_em = v_now,
        excluido_por = v_actor_id
    WHERE id = p_caso_id
      AND excluido_em IS NULL
    RETURNING cliente_id INTO v_cliente_id;

    IF v_cliente_id IS NULL THEN
        RAISE EXCEPTION 'caso nao encontrado ou ja excluido';
    END IF;

    UPDATE public.prazos_eventos
    SET excluido_em = v_now,
        excluido_por = v_actor_id
    WHERE caso_id = p_caso_id
      AND excluido_em IS NULL;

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

REVOKE ALL ON FUNCTION public.soft_delete_cliente(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.soft_delete_caso(UUID, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.soft_delete_cliente(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.soft_delete_caso(UUID, TEXT) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Privilegios de Tabela e Row Level Security (RLS)
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.clientes FROM PUBLIC, anon;
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.clientes FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.clientes TO authenticated;

REVOKE ALL ON public.casos_previdenciarios FROM PUBLIC, anon;
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.casos_previdenciarios FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.casos_previdenciarios TO authenticated;

REVOKE ALL ON public.prazos_eventos FROM PUBLIC, anon;
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.prazos_eventos FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.prazos_eventos TO authenticated;

ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clientes FORCE ROW LEVEL SECURITY;

ALTER TABLE public.casos_previdenciarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.casos_previdenciarios FORCE ROW LEVEL SECURITY;

ALTER TABLE public.prazos_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prazos_eventos FORCE ROW LEVEL SECURITY;

-- Policies: clientes
CREATE POLICY clientes_select_ativos
    ON public.clientes
    FOR SELECT
    TO authenticated
    USING (
        private.is_active_colaborador()
        AND excluido_em IS NULL
    );

CREATE POLICY clientes_insert_ativos
    ON public.clientes
    FOR INSERT
    TO authenticated
    WITH CHECK (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND excluido_por IS NULL
        AND (criado_por IS NULL OR criado_por = private.current_colaborador_id())
    );

CREATE POLICY clientes_update_ativos
    ON public.clientes
    FOR UPDATE
    TO authenticated
    USING (
        private.is_active_colaborador()
        AND excluido_em IS NULL
    )
    WITH CHECK (
        private.is_active_colaborador()
        AND excluido_em IS NULL
    );

-- Policies: casos_previdenciarios
CREATE POLICY casos_select_ativos
    ON public.casos_previdenciarios
    FOR SELECT
    TO authenticated
    USING (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND EXISTS (
            SELECT 1
            FROM public.clientes cl
            WHERE cl.id = cliente_id
              AND cl.excluido_em IS NULL
        )
    );

CREATE POLICY casos_insert_ativos
    ON public.casos_previdenciarios
    FOR INSERT
    TO authenticated
    WITH CHECK (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND excluido_por IS NULL
        AND (criado_por IS NULL OR criado_por = private.current_colaborador_id())
        AND EXISTS (
            SELECT 1
            FROM public.clientes cl
            WHERE cl.id = cliente_id
              AND cl.excluido_em IS NULL
        )
    );

CREATE POLICY casos_update_ativos
    ON public.casos_previdenciarios
    FOR UPDATE
    TO authenticated
    USING (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND EXISTS (
            SELECT 1
            FROM public.clientes cl
            WHERE cl.id = cliente_id
              AND cl.excluido_em IS NULL
        )
    )
    WITH CHECK (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND EXISTS (
            SELECT 1
            FROM public.clientes cl
            WHERE cl.id = cliente_id
              AND cl.excluido_em IS NULL
        )
    );

-- Policies: prazos_eventos
CREATE POLICY prazos_select_ativos
    ON public.prazos_eventos
    FOR SELECT
    TO authenticated
    USING (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND EXISTS (
            SELECT 1
            FROM public.casos_previdenciarios ca
            JOIN public.clientes cl ON cl.id = ca.cliente_id
            WHERE ca.id = caso_id
              AND ca.excluido_em IS NULL
              AND cl.excluido_em IS NULL
        )
    );

CREATE POLICY prazos_insert_ativos
    ON public.prazos_eventos
    FOR INSERT
    TO authenticated
    WITH CHECK (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND excluido_por IS NULL
        AND (criado_por IS NULL OR criado_por = private.current_colaborador_id())
        AND EXISTS (
            SELECT 1
            FROM public.casos_previdenciarios ca
            JOIN public.clientes cl ON cl.id = ca.cliente_id
            WHERE ca.id = caso_id
              AND ca.excluido_em IS NULL
              AND cl.excluido_em IS NULL
        )
    );

CREATE POLICY prazos_update_ativos
    ON public.prazos_eventos
    FOR UPDATE
    TO authenticated
    USING (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND EXISTS (
            SELECT 1
            FROM public.casos_previdenciarios ca
            JOIN public.clientes cl ON cl.id = ca.cliente_id
            WHERE ca.id = caso_id
              AND ca.excluido_em IS NULL
              AND cl.excluido_em IS NULL
        )
    )
    WITH CHECK (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND EXISTS (
            SELECT 1
            FROM public.casos_previdenciarios ca
            JOIN public.clientes cl ON cl.id = ca.cliente_id
            WHERE ca.id = caso_id
              AND ca.excluido_em IS NULL
              AND cl.excluido_em IS NULL
        )
    );
