-- Migration 009: Recepção, Fila Comercial (3 mesas), Indicadores, Extensão de Clientes e Tags de Timeline
-- Referências: ADR-0002, ADR-0003 e ADR-0004

-- ---------------------------------------------------------------------------
-- 1. Tabela public.indicadores (Indicadores fixos do escritório)
-- ---------------------------------------------------------------------------
CREATE TABLE public.indicadores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nome TEXT NOT NULL CHECK (char_length(btrim(nome)) BETWEEN 2 AND 120),
    telefone TEXT CHECK (telefone IS NULL OR char_length(btrim(telefone)) <= 30),
    observacoes TEXT CHECK (observacoes IS NULL OR char_length(btrim(observacoes)) <= 500),
    ativo BOOLEAN NOT NULL DEFAULT true,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    criado_por UUID NOT NULL DEFAULT private.current_colaborador_id() REFERENCES public.colaboradores(id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX uq_indicadores_nome_ativo
    ON public.indicadores (lower(btrim(nome)))
    WHERE ativo = true;

CREATE OR REPLACE FUNCTION public.guard_indicadores_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
        RAISE EXCEPTION 'id do indicador e imutavel';
    END IF;
    IF NEW.criado_em IS DISTINCT FROM OLD.criado_em THEN
        RAISE EXCEPTION 'criado_em do indicador e imutavel';
    END IF;
    IF NEW.criado_por IS DISTINCT FROM OLD.criado_por THEN
        RAISE EXCEPTION 'criado_por do indicador e imutavel';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_indicadores_set_atualizado_em
    BEFORE UPDATE ON public.indicadores
    FOR EACH ROW
    EXECUTE FUNCTION public.set_atualizado_em();

CREATE TRIGGER trg_indicadores_guard_update
    BEFORE UPDATE ON public.indicadores
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_indicadores_update();

REVOKE ALL ON public.indicadores FROM PUBLIC, anon;
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.indicadores FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.indicadores TO authenticated;

ALTER TABLE public.indicadores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.indicadores FORCE ROW LEVEL SECURITY;

CREATE POLICY indicadores_select_ativos
    ON public.indicadores
    FOR SELECT
    TO authenticated
    USING (private.is_active_colaborador());

CREATE POLICY indicadores_insert_ativos
    ON public.indicadores
    FOR INSERT
    TO authenticated
    WITH CHECK (
        private.is_active_colaborador()
        AND criado_por = private.current_colaborador_id()
    );

CREATE POLICY indicadores_update_ativos
    ON public.indicadores
    FOR UPDATE
    TO authenticated
    USING (private.current_colaborador_papel() IN ('admin', 'advogado', 'analista', 'atendimento'))
    WITH CHECK (private.current_colaborador_papel() IN ('admin', 'advogado', 'analista', 'atendimento'));

-- ---------------------------------------------------------------------------
-- 2. Extensão aditiva de public.clientes (Contato, CadÚnico, Indicador, CID-10, Benefício)
-- ---------------------------------------------------------------------------
ALTER TABLE public.clientes
    ADD COLUMN IF NOT EXISTS telefone_tipo TEXT NOT NULL DEFAULT 'titular' CHECK (
        telefone_tipo IN ('titular', 'acompanhante')
    ),
    ADD COLUMN IF NOT EXISTS telefone_acompanhante TEXT CHECK (
        telefone_acompanhante IS NULL OR char_length(btrim(telefone_acompanhante)) <= 30
    ),
    ADD COLUMN IF NOT EXISTS nome_acompanhante TEXT CHECK (
        nome_acompanhante IS NULL OR char_length(btrim(nome_acompanhante)) <= 120
    ),
    ADD COLUMN IF NOT EXISTS vinculo_acompanhante TEXT CHECK (
        vinculo_acompanhante IS NULL OR char_length(btrim(vinculo_acompanhante)) <= 60
    ),
    ADD COLUMN IF NOT EXISTS cadunico_status TEXT NOT NULL DEFAULT 'nao_informado' CHECK (
        cadunico_status IN ('nao_informado', 'nao_possui', 'possui')
    ),
    ADD COLUMN IF NOT EXISTS cadunico_ultima_atualizacao DATE,
    ADD COLUMN IF NOT EXISTS indicador_id UUID REFERENCES public.indicadores(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS indicador_avulso TEXT CHECK (
        indicador_avulso IS NULL OR char_length(btrim(indicador_avulso)) BETWEEN 2 AND 120
    ),
    ADD COLUMN IF NOT EXISTS cid_principal TEXT CHECK (
        cid_principal IS NULL OR cid_principal ~ '^[A-Z][0-9]{2}(\.[0-9A-Z]{1,2})?$'
    ),
    ADD COLUMN IF NOT EXISTS cids_secundarios TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS beneficio_interesse TEXT CHECK (
        beneficio_interesse IS NULL OR beneficio_interesse IN (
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
    ADD CONSTRAINT chk_clientes_cadunico_consistencia CHECK (
        (cadunico_status = 'possui' AND cadunico_ultima_atualizacao IS NOT NULL)
        OR (cadunico_status <> 'possui' AND cadunico_ultima_atualizacao IS NULL)
    ),
    ADD CONSTRAINT chk_clientes_indicador_exclusivo CHECK (
        NOT (indicador_id IS NOT NULL AND indicador_avulso IS NOT NULL)
    );

CREATE INDEX idx_clientes_indicador_ativo
    ON public.clientes (indicador_id)
    WHERE excluido_em IS NULL AND indicador_id IS NOT NULL;

CREATE INDEX idx_clientes_beneficio_interesse_ativo
    ON public.clientes (beneficio_interesse)
    WHERE excluido_em IS NULL AND beneficio_interesse IS NOT NULL;

CREATE OR REPLACE FUNCTION public.validate_clientes_ext_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_cid TEXT;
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

DROP TRIGGER IF EXISTS trg_clientes_validate_ext ON public.clientes;
CREATE TRIGGER trg_clientes_validate_ext
    BEFORE INSERT OR UPDATE ON public.clientes
    FOR EACH ROW
    EXECUTE FUNCTION public.validate_clientes_ext_write();

-- Concede SELECT explicito nas novas colunas (mantendo cpf revogado de authenticated!)
GRANT SELECT (
    telefone_tipo,
    telefone_acompanhante,
    nome_acompanhante,
    vinculo_acompanhante,
    cadunico_status,
    cadunico_ultima_atualizacao,
    indicador_id,
    indicador_avulso,
    cid_principal,
    cids_secundarios,
    beneficio_interesse
) ON public.clientes TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Tabela public.atendimentos_recepcao (Recepção + Fila Comercial 3 mesas)
-- ---------------------------------------------------------------------------
CREATE TABLE public.atendimentos_recepcao (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    visita_id UUID NOT NULL DEFAULT gen_random_uuid(),
    cliente_id UUID NOT NULL REFERENCES public.clientes(id) ON DELETE RESTRICT,
    mesa_destino TEXT NOT NULL CHECK (
        mesa_destino IN ('consultor', 'administradora_principal', 'consultor_juridico')
    ),
    status TEXT NOT NULL DEFAULT 'aguardando' CHECK (
        status IN ('aguardando', 'em_atendimento', 'atendido', 'cancelado')
    ),
    beneficio_foco TEXT CHECK (
        beneficio_foco IS NULL OR beneficio_foco IN (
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
    observacao_recepcao TEXT CHECK (
        observacao_recepcao IS NULL OR char_length(btrim(observacao_recepcao)) <= 1000
    ),
    resumo_atendimento TEXT CHECK (
        resumo_atendimento IS NULL OR char_length(btrim(resumo_atendimento)) <= 4000
    ),
    recepcionista_id UUID NOT NULL DEFAULT private.current_colaborador_id() REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    atendente_id UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    chegou_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    iniciou_atendimento_em TIMESTAMPTZ,
    finalizou_atendimento_em TIMESTAMPTZ,
    encerrado_automaticamente BOOLEAN NOT NULL DEFAULT false,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    criado_por UUID NOT NULL DEFAULT private.current_colaborador_id() REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    excluido_em TIMESTAMPTZ,
    excluido_por UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    CONSTRAINT chk_atendimentos_soft_delete CHECK (
        (excluido_em IS NULL AND excluido_por IS NULL)
        OR (excluido_em IS NOT NULL AND excluido_por IS NOT NULL)
    ),
    CONSTRAINT chk_atendimentos_timestamps CHECK (
        (iniciou_atendimento_em IS NULL OR iniciou_atendimento_em >= chegou_em)
        AND (
            finalizou_atendimento_em IS NULL
            OR finalizou_atendimento_em >= COALESCE(iniciou_atendimento_em, chegou_em)
        )
    ),
    CONSTRAINT chk_atendimentos_status_consistencia CHECK (
        (status = 'aguardando' AND atendente_id IS NULL AND iniciou_atendimento_em IS NULL AND finalizou_atendimento_em IS NULL)
        OR (status = 'em_atendimento' AND atendente_id IS NOT NULL AND iniciou_atendimento_em IS NOT NULL AND finalizou_atendimento_em IS NULL)
        OR (status = 'atendido' AND atendente_id IS NOT NULL AND iniciou_atendimento_em IS NOT NULL AND finalizou_atendimento_em IS NOT NULL)
        OR (status = 'cancelado' AND finalizou_atendimento_em IS NOT NULL)
    )
);

CREATE INDEX idx_atendimentos_fila_ativa
    ON public.atendimentos_recepcao (mesa_destino, status, chegou_em ASC)
    WHERE excluido_em IS NULL;

CREATE INDEX idx_atendimentos_cliente_ativo
    ON public.atendimentos_recepcao (cliente_id, chegou_em DESC)
    WHERE excluido_em IS NULL;

CREATE INDEX idx_atendimentos_visita
    ON public.atendimentos_recepcao (visita_id)
    WHERE excluido_em IS NULL;

CREATE OR REPLACE FUNCTION public.validate_atendimentos_recepcao_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_cliente_ativo BOOLEAN;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.excluido_em IS NOT NULL THEN
            RAISE EXCEPTION 'atendimento excluido nao pode ser alterado';
        END IF;

        IF OLD.excluido_em IS NULL
           AND NEW.excluido_em IS NOT NULL
           AND current_setting('app.allow_soft_delete', true) = 'true' THEN
            RETURN NEW;
        END IF;

        IF current_setting('app.allow_atendimento_transition', true) IS DISTINCT FROM 'true' THEN
            RAISE EXCEPTION 'transicao de atendimento permitida apenas via RPC controlada' USING ERRCODE = '42501';
        END IF;

        IF NEW.cliente_id IS DISTINCT FROM OLD.cliente_id
           OR NEW.visita_id IS DISTINCT FROM OLD.visita_id
           OR NEW.recepcionista_id IS DISTINCT FROM OLD.recepcionista_id
           OR NEW.chegou_em IS DISTINCT FROM OLD.chegou_em THEN
            RAISE EXCEPTION 'campos de origem do atendimento sao imutaveis';
        END IF;

        RETURN NEW;
    END IF;

    -- INSERT
    IF NEW.status <> 'aguardando' THEN
        RAISE EXCEPTION 'novo atendimento deve iniciar com status aguardando';
    END IF;

    IF NEW.recepcionista_id IS DISTINCT FROM NEW.criado_por THEN
        RAISE EXCEPTION 'recepcionista_id deve corresponder a criado_por';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.clientes cl
        WHERE cl.id = NEW.cliente_id
          AND cl.excluido_em IS NULL
    ) INTO v_cliente_ativo;

    IF NOT v_cliente_ativo THEN
        RAISE EXCEPTION 'cliente nao encontrado ou excluido';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_atendimentos_set_atualizado_em
    BEFORE UPDATE ON public.atendimentos_recepcao
    FOR EACH ROW
    EXECUTE FUNCTION public.set_atualizado_em();

CREATE TRIGGER trg_atendimentos_guard_update
    BEFORE UPDATE ON public.atendimentos_recepcao
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_soft_delete_columns();

CREATE TRIGGER trg_atendimentos_validate_write
    BEFORE INSERT OR UPDATE ON public.atendimentos_recepcao
    FOR EACH ROW
    EXECUTE FUNCTION public.validate_atendimentos_recepcao_write();

REVOKE ALL ON public.atendimentos_recepcao FROM PUBLIC, anon;
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER, UPDATE ON public.atendimentos_recepcao FROM authenticated;
GRANT SELECT, INSERT ON public.atendimentos_recepcao TO authenticated;

ALTER TABLE public.atendimentos_recepcao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.atendimentos_recepcao FORCE ROW LEVEL SECURITY;

CREATE POLICY atendimentos_select_ativos
    ON public.atendimentos_recepcao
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

CREATE POLICY atendimentos_insert_ativos
    ON public.atendimentos_recepcao
    FOR INSERT
    TO authenticated
    WITH CHECK (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND excluido_por IS NULL
        AND status = 'aguardando'
        AND criado_por = private.current_colaborador_id()
        AND recepcionista_id = private.current_colaborador_id()
        AND EXISTS (
            SELECT 1
            FROM public.clientes cl
            WHERE cl.id = cliente_id
              AND cl.excluido_em IS NULL
        )
    );

-- ---------------------------------------------------------------------------
-- 4. Tag de atendimento na timeline (public.atualizacoes_chat)
-- ---------------------------------------------------------------------------
ALTER TABLE public.atualizacoes_chat
    ADD COLUMN IF NOT EXISTS tag_atendimento TEXT NOT NULL DEFAULT 'geral' CHECK (
        tag_atendimento IN (
            'geral',
            'atendimento',
            'pagamento',
            'acerto_financeiro',
            'exigencia_inss',
            'documento'
        )
    );

CREATE OR REPLACE FUNCTION public.validate_atualizacoes_chat_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_cliente_ativo BOOLEAN;
    v_caso_cliente_id UUID;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.excluido_em IS NOT NULL THEN
            RAISE EXCEPTION 'atualizacao excluida nao pode ser alterada';
        END IF;

        IF OLD.excluido_em IS NULL
           AND NEW.excluido_em IS NOT NULL
           AND current_setting('app.allow_soft_delete', true) = 'true' THEN
            RETURN NEW;
        END IF;

        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.criado_em IS DISTINCT FROM OLD.criado_em
           OR NEW.criado_por IS DISTINCT FROM OLD.criado_por THEN
            RAISE EXCEPTION 'identidade e autoria da atualizacao sao imutaveis';
        END IF;

        IF NEW.cliente_id IS DISTINCT FROM OLD.cliente_id THEN
            RAISE EXCEPTION 'cliente_id da atualizacao e imutavel';
        END IF;

        IF NEW.caso_id IS DISTINCT FROM OLD.caso_id THEN
            RAISE EXCEPTION 'caso_id da atualizacao e imutavel';
        END IF;

        IF NEW.tipo_evento IS DISTINCT FROM OLD.tipo_evento THEN
            RAISE EXCEPTION 'tipo_evento da atualizacao e imutavel';
        END IF;

        IF NEW.tag_atendimento IS DISTINCT FROM OLD.tag_atendimento THEN
            RAISE EXCEPTION 'tag_atendimento da atualizacao e imutavel';
        END IF;

        IF NEW.mensagem IS DISTINCT FROM OLD.mensagem THEN
            RAISE EXCEPTION 'mensagem da atualizacao e imutavel';
        END IF;
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.clientes cl
        WHERE cl.id = NEW.cliente_id
          AND cl.excluido_em IS NULL
    ) INTO v_cliente_ativo;

    IF NOT v_cliente_ativo THEN
        RAISE EXCEPTION 'cliente nao encontrado ou excluido';
    END IF;

    IF NEW.caso_id IS NOT NULL THEN
        SELECT ca.cliente_id
        INTO v_caso_cliente_id
        FROM public.casos_previdenciarios ca
        WHERE ca.id = NEW.caso_id
          AND ca.excluido_em IS NULL;

        IF v_caso_cliente_id IS NULL THEN
            RAISE EXCEPTION 'caso previdenciario nao encontrado ou excluido';
        END IF;

        IF v_caso_cliente_id IS DISTINCT FROM NEW.cliente_id THEN
            RAISE EXCEPTION 'cliente_id da atualizacao diverge do caso informado';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP FUNCTION IF EXISTS public.listar_atualizacoes_chat(UUID, UUID, INTEGER, INTEGER);
CREATE FUNCTION public.listar_atualizacoes_chat(
    p_cliente_id UUID,
    p_caso_id UUID DEFAULT NULL,
    p_limit INTEGER DEFAULT 100,
    p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
    id UUID,
    cliente_id UUID,
    caso_id UUID,
    mensagem TEXT,
    tipo_evento TEXT,
    tag_atendimento TEXT,
    fixada BOOLEAN,
    criado_em TIMESTAMPTZ,
    atualizado_em TIMESTAMPTZ,
    criado_por UUID,
    autor_nome TEXT,
    autor_papel TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200);
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
    IF NOT private.is_active_colaborador() THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        ac.id,
        ac.cliente_id,
        ac.caso_id,
        ac.mensagem,
        ac.tipo_evento,
        ac.tag_atendimento,
        ac.fixada,
        ac.criado_em,
        ac.atualizado_em,
        ac.criado_por,
        co.nome_completo AS autor_nome,
        co.papel AS autor_papel
    FROM public.atualizacoes_chat ac
    JOIN public.clientes cl
      ON cl.id = ac.cliente_id
     AND cl.excluido_em IS NULL
    JOIN public.colaboradores co
      ON co.id = ac.criado_por
    LEFT JOIN public.casos_previdenciarios ca
      ON ca.id = ac.caso_id
    WHERE ac.excluido_em IS NULL
      AND ac.cliente_id = p_cliente_id
      AND (p_caso_id IS NULL OR ac.caso_id = p_caso_id)
      AND (ac.caso_id IS NULL OR ca.excluido_em IS NULL)
    ORDER BY ac.fixada DESC, ac.criado_em DESC
    LIMIT v_limit OFFSET v_offset;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. RPCs de Recepção, Fila Comercial (Atômicas) e Carteira de Clientes
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.listar_atendimentos_dia(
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
    mesa_destino TEXT,
    status TEXT,
    beneficio_foco TEXT,
    observacao_recepcao TEXT,
    resumo_atendimento TEXT,
    recepcionista_id UUID,
    recepcionista_nome TEXT,
    atendente_id UUID,
    atendente_nome TEXT,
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
        a.mesa_destino,
        a.status,
        a.beneficio_foco,
        a.observacao_recepcao,
        a.resumo_atendimento,
        a.recepcionista_id,
        rec.nome_completo AS recepcionista_nome,
        a.atendente_id,
        ate.nome_completo AS atendente_nome,
        a.chegou_em,
        a.iniciou_atendimento_em,
        a.finalizou_atendimento_em,
        a.encerrado_automaticamente,
        v_now AS server_now
    FROM public.atendimentos_recepcao a
    JOIN public.clientes cl
      ON cl.id = a.cliente_id
     AND cl.excluido_em IS NULL
    JOIN public.colaboradores rec
      ON rec.id = a.recepcionista_id
    LEFT JOIN public.colaboradores ate
      ON ate.id = a.atendente_id
    WHERE a.excluido_em IS NULL
      AND a.chegou_em >= v_start
      AND a.chegou_em < v_end
      AND (v_mesa IS NULL OR a.mesa_destino = v_mesa)
    ORDER BY a.chegou_em ASC;
END;
$$;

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
    v_now TIMESTAMPTZ := now();
    v_row public.atendimentos_recepcao%ROWTYPE;
    v_exists BOOLEAN;
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();

    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'colaborador inativo ou nao autenticado' USING ERRCODE = '42501';
    END IF;

    PERFORM set_config('app.allow_atendimento_transition', 'true', true);

    UPDATE public.atendimentos_recepcao a
    SET status = 'em_atendimento',
        atendente_id = v_actor_id,
        iniciou_atendimento_em = v_now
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
    WITH cliente_base AS (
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
            COALESCE(
                (
                    SELECT ARRAY(
                        SELECT DISTINCT b
                        FROM (
                            SELECT cl.beneficio_interesse AS b
                            WHERE cl.beneficio_interesse IS NOT NULL
                            UNION
                            SELECT ca.especie_beneficio AS b
                            FROM public.casos_previdenciarios ca
                            WHERE ca.cliente_id = cl.id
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
                WHERE ca.cliente_id = cl.id
                  AND ca.excluido_em IS NULL
            ) AS total_casos,
            (
                SELECT count(*)
                FROM public.atualizacoes_chat ac
                WHERE ac.cliente_id = cl.id
                  AND ac.excluido_em IS NULL
            ) AS total_mensagens,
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
    )
    SELECT cb.*
    FROM cliente_base cb
    WHERE v_beneficio IS NULL
       OR v_beneficio = ANY(cb.beneficios)
    ORDER BY cb.nome_completo ASC
    LIMIT v_limit OFFSET v_offset;
END;
$$;

-- Atualiza soft_delete_cliente para cascatear logicamente atendimentos_recepcao tambem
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

    UPDATE public.atendimentos_recepcao
    SET excluido_em = v_now,
        excluido_por = v_actor_id
    WHERE cliente_id = p_cliente_id
      AND excluido_em IS NULL;

    UPDATE public.anexos_documentos
    SET excluido_em = v_now,
        excluido_por = v_actor_id,
        status_upload = 'excluido'
    WHERE cliente_id = p_cliente_id
      AND excluido_em IS NULL;

    UPDATE public.atualizacoes_chat
    SET excluido_em = v_now,
        excluido_por = v_actor_id
    WHERE cliente_id = p_cliente_id
      AND excluido_em IS NULL;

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

-- ---------------------------------------------------------------------------
-- 6. Privilégios de Funções e RPCs
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.guard_indicadores_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_clientes_ext_write() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_atendimentos_recepcao_write() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_atualizacoes_chat_write() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.listar_atualizacoes_chat(UUID, UUID, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listar_atendimentos_dia(DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.puxar_atendimento_comercial(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finalizar_atendimento_comercial(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancelar_atendimento_recepcao(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listar_carteira_clientes(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.listar_atualizacoes_chat(UUID, UUID, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.listar_atendimentos_dia(DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.puxar_atendimento_comercial(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalizar_atendimento_comercial(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancelar_atendimento_recepcao(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.listar_carteira_clientes(TEXT, TEXT, INTEGER, INTEGER) TO authenticated;
