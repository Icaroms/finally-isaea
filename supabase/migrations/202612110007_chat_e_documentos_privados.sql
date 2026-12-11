-- Migration 007: Timeline Interna (atualizacoes_chat), Documentos Privados (anexos_documentos),
-- Bucket privado, policies RLS de storage.objects e RPCs transacionais com auditoria LGPD.
-- Referencias: ADR-0002, ADR-0003 e ADR-0004

-- ---------------------------------------------------------------------------
-- 1. Tabela public.atualizacoes_chat (Timeline Interna por Cliente/Caso)
-- ---------------------------------------------------------------------------
CREATE TABLE public.atualizacoes_chat (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cliente_id UUID NOT NULL REFERENCES public.clientes(id) ON DELETE RESTRICT,
    caso_id UUID REFERENCES public.casos_previdenciarios(id) ON DELETE RESTRICT,
    mensagem TEXT NOT NULL CHECK (char_length(btrim(mensagem)) BETWEEN 1 AND 8000),
    tipo_evento TEXT NOT NULL DEFAULT 'nota_interna' CHECK (
        tipo_evento IN (
            'nota_interna',
            'andamento_inss',
            'andamento_judicial',
            'atendimento_cliente',
            'exigencia',
            'documento'
        )
    ),
    fixada BOOLEAN NOT NULL DEFAULT false,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    criado_por UUID NOT NULL DEFAULT private.current_colaborador_id() REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    excluido_em TIMESTAMPTZ,
    excluido_por UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    CONSTRAINT chk_chat_soft_delete CHECK (
        (excluido_em IS NULL AND excluido_por IS NULL)
        OR (excluido_em IS NOT NULL AND excluido_por IS NOT NULL)
    )
);

CREATE INDEX idx_chat_caso_ativo
    ON public.atualizacoes_chat (caso_id, fixada DESC, criado_em DESC)
    WHERE excluido_em IS NULL;

CREATE INDEX idx_chat_cliente_ativo
    ON public.atualizacoes_chat (cliente_id, fixada DESC, criado_em DESC)
    WHERE excluido_em IS NULL;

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

        IF NEW.cliente_id IS DISTINCT FROM OLD.cliente_id THEN
            RAISE EXCEPTION 'cliente_id da atualizacao e imutavel';
        END IF;

        IF NEW.caso_id IS DISTINCT FROM OLD.caso_id THEN
            RAISE EXCEPTION 'caso_id da atualizacao e imutavel';
        END IF;

        IF NEW.tipo_evento IS DISTINCT FROM OLD.tipo_evento THEN
            RAISE EXCEPTION 'tipo_evento da atualizacao e imutavel';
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

CREATE TRIGGER trg_chat_set_atualizado_em
    BEFORE UPDATE ON public.atualizacoes_chat
    FOR EACH ROW
    EXECUTE FUNCTION public.set_atualizado_em();

CREATE TRIGGER trg_chat_guard_update
    BEFORE UPDATE ON public.atualizacoes_chat
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_soft_delete_columns();

CREATE TRIGGER trg_chat_validate_write
    BEFORE INSERT OR UPDATE ON public.atualizacoes_chat
    FOR EACH ROW
    EXECUTE FUNCTION public.validate_atualizacoes_chat_write();

-- ---------------------------------------------------------------------------
-- 2. Tabela public.anexos_documentos (Metadados e Localizacao Agnóstica S3)
-- ---------------------------------------------------------------------------
CREATE TABLE public.anexos_documentos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cliente_id UUID NOT NULL REFERENCES public.clientes(id) ON DELETE RESTRICT,
    caso_id UUID REFERENCES public.casos_previdenciarios(id) ON DELETE RESTRICT,
    atualizacao_id UUID REFERENCES public.atualizacoes_chat(id) ON DELETE RESTRICT,
    provedor TEXT NOT NULL DEFAULT 'supabase' CHECK (
        provedor IN ('supabase', 'cloudflare_r2')
    ),
    bucket_nome TEXT NOT NULL DEFAULT 'documentos-privados' CHECK (
        bucket_nome = 'documentos-privados'
    ),
    chave_arquivo TEXT NOT NULL CHECK (
        chave_arquivo ~ '^clientes/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$'
    ),
    nome_original TEXT NOT NULL CHECK (char_length(btrim(nome_original)) BETWEEN 1 AND 255),
    categoria_documento TEXT NOT NULL CHECK (
        categoria_documento IN (
            'cnis',
            'laudo_medico',
            'carta_exigencia',
            'procuracao',
            'identificacao',
            'comprovante_residencia',
            'ctps_ppp',
            'processo_administrativo',
            'outro'
        )
    ),
    mime_type TEXT NOT NULL CHECK (
        mime_type IN ('application/pdf', 'image/jpeg', 'image/png')
    ),
    tamanho_bytes BIGINT NOT NULL CHECK (tamanho_bytes > 0 AND tamanho_bytes <= 52428800),
    sha256_hash CHAR(64) NOT NULL CHECK (sha256_hash ~ '^[0-9a-f]{64}$'),
    status_upload TEXT NOT NULL DEFAULT 'pendente' CHECK (
        status_upload IN ('pendente', 'disponivel', 'quarentena', 'excluido')
    ),
    enviado_por UUID NOT NULL DEFAULT private.current_colaborador_id() REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    criado_por UUID NOT NULL DEFAULT private.current_colaborador_id() REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    excluido_em TIMESTAMPTZ,
    excluido_por UUID REFERENCES public.colaboradores(id) ON DELETE RESTRICT,
    CONSTRAINT uq_anexos_provedor_bucket_chave UNIQUE (provedor, bucket_nome, chave_arquivo),
    CONSTRAINT chk_anexos_soft_delete CHECK (
        (excluido_em IS NULL AND excluido_por IS NULL AND status_upload <> 'excluido')
        OR (excluido_em IS NOT NULL AND excluido_por IS NOT NULL AND status_upload = 'excluido')
    )
);

CREATE INDEX idx_anexos_caso_disponivel
    ON public.anexos_documentos (caso_id, criado_em DESC)
    WHERE excluido_em IS NULL AND status_upload = 'disponivel';

CREATE INDEX idx_anexos_cliente_cat_disponivel
    ON public.anexos_documentos (cliente_id, categoria_documento, criado_em DESC)
    WHERE excluido_em IS NULL AND status_upload = 'disponivel';

CREATE INDEX idx_anexos_chave_ativa
    ON public.anexos_documentos (bucket_nome, chave_arquivo)
    WHERE excluido_em IS NULL;

CREATE OR REPLACE FUNCTION public.validate_anexos_documentos_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_cliente_ativo BOOLEAN;
    v_caso_cliente_id UUID;
    v_chat_cliente_id UUID;
    v_chat_caso_id UUID;
    v_key_cliente_id UUID;
    v_expected_ext TEXT;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.excluido_em IS NOT NULL THEN
            RAISE EXCEPTION 'documento excluido nao pode ser alterado';
        END IF;

        IF OLD.excluido_em IS NULL
           AND NEW.excluido_em IS NOT NULL
           AND current_setting('app.allow_soft_delete', true) = 'true' THEN
            NEW.status_upload := 'excluido';
            RETURN NEW;
        END IF;

        IF NEW.cliente_id IS DISTINCT FROM OLD.cliente_id
           OR NEW.caso_id IS DISTINCT FROM OLD.caso_id
           OR NEW.atualizacao_id IS DISTINCT FROM OLD.atualizacao_id
           OR NEW.provedor IS DISTINCT FROM OLD.provedor
           OR NEW.bucket_nome IS DISTINCT FROM OLD.bucket_nome
           OR NEW.chave_arquivo IS DISTINCT FROM OLD.chave_arquivo
           OR NEW.nome_original IS DISTINCT FROM OLD.nome_original
           OR NEW.categoria_documento IS DISTINCT FROM OLD.categoria_documento
           OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
           OR NEW.tamanho_bytes IS DISTINCT FROM OLD.tamanho_bytes
           OR NEW.sha256_hash IS DISTINCT FROM OLD.sha256_hash
           OR NEW.enviado_por IS DISTINCT FROM OLD.enviado_por THEN
            RAISE EXCEPTION 'metadados imutaveis do documento nao podem ser alterados';
        END IF;

        IF NEW.status_upload IS DISTINCT FROM OLD.status_upload THEN
            IF current_setting('app.allow_upload_status_transition', true) IS DISTINCT FROM 'true' THEN
                RAISE EXCEPTION 'transicao de status_upload permitida apenas via RPC controlada' USING ERRCODE = '42501';
            END IF;

            IF OLD.status_upload <> 'pendente' OR NEW.status_upload NOT IN ('disponivel', 'quarentena') THEN
                RAISE EXCEPTION 'transicao invalida de status_upload (% -> %)', OLD.status_upload, NEW.status_upload;
            END IF;
        END IF;

        RETURN NEW;
    END IF;

    -- Validacoes de INSERT
    IF NEW.status_upload <> 'pendente' THEN
        RAISE EXCEPTION 'novo anexo deve iniciar com status_upload pendente';
    END IF;

    IF NEW.enviado_por IS DISTINCT FROM NEW.criado_por THEN
        RAISE EXCEPTION 'enviado_por deve corresponder a criado_por';
    END IF;

    v_key_cliente_id := split_part(NEW.chave_arquivo, '/', 2)::uuid;
    IF v_key_cliente_id IS DISTINCT FROM NEW.cliente_id THEN
        RAISE EXCEPTION 'chave_arquivo deve pertencer ao cliente_id informado';
    END IF;

    v_expected_ext := CASE NEW.mime_type
        WHEN 'application/pdf' THEN '.pdf'
        WHEN 'image/jpeg' THEN '.jpg'
        WHEN 'image/png' THEN '.png'
        ELSE NULL
    END;

    IF v_expected_ext IS NULL OR right(NEW.chave_arquivo, 4) <> v_expected_ext THEN
        RAISE EXCEPTION 'extensao da chave_arquivo nao corresponde ao mime_type';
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
            RAISE EXCEPTION 'cliente_id do documento diverge do caso informado';
        END IF;
    END IF;

    IF NEW.atualizacao_id IS NOT NULL THEN
        SELECT ac.cliente_id, ac.caso_id
        INTO v_chat_cliente_id, v_chat_caso_id
        FROM public.atualizacoes_chat ac
        WHERE ac.id = NEW.atualizacao_id
          AND ac.excluido_em IS NULL;

        IF v_chat_cliente_id IS NULL THEN
            RAISE EXCEPTION 'atualizacao_id nao encontrada ou excluida';
        END IF;

        IF v_chat_cliente_id IS DISTINCT FROM NEW.cliente_id THEN
            RAISE EXCEPTION 'atualizacao_id diverge do cliente_id informado';
        END IF;

        IF v_chat_caso_id IS NOT NULL AND NEW.caso_id IS DISTINCT FROM v_chat_caso_id THEN
            RAISE EXCEPTION 'atualizacao_id diverge do caso_id informado';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_anexos_set_atualizado_em
    BEFORE UPDATE ON public.anexos_documentos
    FOR EACH ROW
    EXECUTE FUNCTION public.set_atualizado_em();

CREATE TRIGGER trg_anexos_guard_update
    BEFORE UPDATE ON public.anexos_documentos
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_soft_delete_columns();

CREATE TRIGGER trg_anexos_validate_write
    BEFORE INSERT OR UPDATE ON public.anexos_documentos
    FOR EACH ROW
    EXECUTE FUNCTION public.validate_anexos_documentos_write();

-- ---------------------------------------------------------------------------
-- 3. Privilegios e Row Level Security (RLS)
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.atualizacoes_chat FROM PUBLIC, anon;
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.atualizacoes_chat FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.atualizacoes_chat TO authenticated;

REVOKE ALL ON public.anexos_documentos FROM PUBLIC, anon;
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER, UPDATE ON public.anexos_documentos FROM authenticated;
GRANT SELECT, INSERT ON public.anexos_documentos TO authenticated;

ALTER TABLE public.atualizacoes_chat ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.atualizacoes_chat FORCE ROW LEVEL SECURITY;

ALTER TABLE public.anexos_documentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anexos_documentos FORCE ROW LEVEL SECURITY;

-- Policies: atualizacoes_chat
CREATE POLICY chat_select_ativos
    ON public.atualizacoes_chat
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
        AND (
            caso_id IS NULL
            OR EXISTS (
                SELECT 1
                FROM public.casos_previdenciarios ca
                WHERE ca.id = caso_id
                  AND ca.excluido_em IS NULL
            )
        )
    );

CREATE POLICY chat_insert_ativos
    ON public.atualizacoes_chat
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
        AND (
            caso_id IS NULL
            OR EXISTS (
                SELECT 1
                FROM public.casos_previdenciarios ca
                WHERE ca.id = caso_id
                  AND ca.cliente_id = cliente_id
                  AND ca.excluido_em IS NULL
            )
        )
    );

CREATE POLICY chat_update_fixada
    ON public.atualizacoes_chat
    FOR UPDATE
    TO authenticated
    USING (
        private.current_colaborador_papel() IN ('admin', 'advogado', 'analista')
        AND excluido_em IS NULL
        AND EXISTS (
            SELECT 1
            FROM public.clientes cl
            WHERE cl.id = cliente_id
              AND cl.excluido_em IS NULL
        )
    )
    WITH CHECK (
        private.current_colaborador_papel() IN ('admin', 'advogado', 'analista')
        AND excluido_em IS NULL
    );

-- Policies: anexos_documentos
CREATE POLICY anexos_select_ativos
    ON public.anexos_documentos
    FOR SELECT
    TO authenticated
    USING (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND (
            status_upload = 'disponivel'
            OR (
                status_upload = 'pendente'
                AND criado_por = private.current_colaborador_id()
            )
        )
        AND EXISTS (
            SELECT 1
            FROM public.clientes cl
            WHERE cl.id = cliente_id
              AND cl.excluido_em IS NULL
        )
        AND (
            caso_id IS NULL
            OR EXISTS (
                SELECT 1
                FROM public.casos_previdenciarios ca
                WHERE ca.id = caso_id
                  AND ca.excluido_em IS NULL
            )
        )
    );

CREATE POLICY anexos_insert_ativos
    ON public.anexos_documentos
    FOR INSERT
    TO authenticated
    WITH CHECK (
        private.is_active_colaborador()
        AND excluido_em IS NULL
        AND excluido_por IS NULL
        AND status_upload = 'pendente'
        AND criado_por = private.current_colaborador_id()
        AND enviado_por = private.current_colaborador_id()
        AND EXISTS (
            SELECT 1
            FROM public.clientes cl
            WHERE cl.id = cliente_id
              AND cl.excluido_em IS NULL
        )
        AND (
            caso_id IS NULL
            OR EXISTS (
                SELECT 1
                FROM public.casos_previdenciarios ca
                WHERE ca.id = caso_id
                  AND ca.cliente_id = cliente_id
                  AND ca.excluido_em IS NULL
            )
        )
    );

-- ---------------------------------------------------------------------------
-- 4. RPCs de Leitura, Transicao de Upload e Soft Delete Transacional
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.listar_atualizacoes_chat(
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

CREATE OR REPLACE FUNCTION public.listar_documentos_operacionais(
    p_cliente_id UUID,
    p_caso_id UUID DEFAULT NULL,
    p_categoria TEXT DEFAULT NULL,
    p_limit INTEGER DEFAULT 100,
    p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
    id UUID,
    cliente_id UUID,
    caso_id UUID,
    atualizacao_id UUID,
    provedor TEXT,
    bucket_nome TEXT,
    chave_arquivo TEXT,
    nome_original TEXT,
    categoria_documento TEXT,
    mime_type TEXT,
    tamanho_bytes BIGINT,
    sha256_hash TEXT,
    status_upload TEXT,
    enviado_por UUID,
    enviado_por_nome TEXT,
    criado_em TIMESTAMPTZ,
    atualizado_em TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200);
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
    v_cat TEXT := NULLIF(btrim(COALESCE(p_categoria, '')), '');
BEGIN
    IF NOT private.is_active_colaborador() THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        d.id,
        d.cliente_id,
        d.caso_id,
        d.atualizacao_id,
        d.provedor,
        d.bucket_nome,
        d.chave_arquivo,
        d.nome_original,
        d.categoria_documento,
        d.mime_type,
        d.tamanho_bytes,
        d.sha256_hash::text,
        d.status_upload,
        d.enviado_por,
        co.nome_completo AS enviado_por_nome,
        d.criado_em,
        d.atualizado_em
    FROM public.anexos_documentos d
    JOIN public.clientes cl
      ON cl.id = d.cliente_id
     AND cl.excluido_em IS NULL
    JOIN public.colaboradores co
      ON co.id = d.enviado_por
    LEFT JOIN public.casos_previdenciarios ca
      ON ca.id = d.caso_id
    WHERE d.excluido_em IS NULL
      AND d.status_upload = 'disponivel'
      AND d.cliente_id = p_cliente_id
      AND (p_caso_id IS NULL OR d.caso_id = p_caso_id)
      AND (v_cat IS NULL OR d.categoria_documento = v_cat)
      AND (d.caso_id IS NULL OR ca.excluido_em IS NULL)
    ORDER BY d.criado_em DESC
    LIMIT v_limit OFFSET v_offset;
END;
$$;

CREATE OR REPLACE FUNCTION public.confirmar_upload_documento(
    p_documento_id UUID
)
RETURNS TABLE (
    id UUID,
    cliente_id UUID,
    caso_id UUID,
    status_upload TEXT,
    chave_arquivo TEXT,
    mime_type TEXT,
    tamanho_bytes BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID;
    v_actor_papel TEXT;
    v_doc public.anexos_documentos%ROWTYPE;
    v_parent_ok BOOLEAN;
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();

    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'colaborador inativo ou nao autenticado' USING ERRCODE = '42501';
    END IF;

    SELECT *
    INTO v_doc
    FROM public.anexos_documentos d
    WHERE d.id = p_documento_id
      AND d.excluido_em IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'documento nao encontrado ou excluido' USING ERRCODE = 'P0002';
    END IF;

    IF v_doc.enviado_por <> v_actor_id AND v_actor_papel <> 'admin' THEN
        RAISE EXCEPTION 'permissao insuficiente para confirmar este upload' USING ERRCODE = '42501';
    END IF;

    IF v_doc.status_upload <> 'pendente' THEN
        RAISE EXCEPTION 'upload nao esta pendente para confirmacao';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.clientes cl
        LEFT JOIN public.casos_previdenciarios ca ON ca.id = v_doc.caso_id
        WHERE cl.id = v_doc.cliente_id
          AND cl.excluido_em IS NULL
          AND (v_doc.caso_id IS NULL OR ca.excluido_em IS NULL)
    ) INTO v_parent_ok;

    IF NOT v_parent_ok THEN
        RAISE EXCEPTION 'cliente ou caso associado foi excluido';
    END IF;

    PERFORM set_config('app.allow_upload_status_transition', 'true', true);

    UPDATE public.anexos_documentos
    SET status_upload = 'disponivel'
    WHERE public.anexos_documentos.id = p_documento_id;

    PERFORM set_config('app.allow_upload_status_transition', 'false', true);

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
        'confirmar_upload_documento',
        'anexos_documentos',
        v_doc.id,
        v_doc.cliente_id,
        v_doc.caso_id,
        true,
        jsonb_build_object(
            'schema_version', 1,
            'categoria', v_doc.categoria_documento,
            'mime_type', v_doc.mime_type,
            'tamanho_bytes', v_doc.tamanho_bytes
        )
    );

    RETURN QUERY
    SELECT
        v_doc.id,
        v_doc.cliente_id,
        v_doc.caso_id,
        'disponivel'::text,
        v_doc.chave_arquivo,
        v_doc.mime_type,
        v_doc.tamanho_bytes;
END;
$$;

CREATE OR REPLACE FUNCTION public.quarentenar_upload_documento(
    p_documento_id UUID,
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
    v_doc public.anexos_documentos%ROWTYPE;
BEGIN
    v_actor_id := private.current_colaborador_id();
    v_actor_papel := private.current_colaborador_papel();

    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'colaborador inativo ou nao autenticado' USING ERRCODE = '42501';
    END IF;

    IF p_motivo IS NULL OR char_length(btrim(p_motivo)) < 3 THEN
        RAISE EXCEPTION 'motivo de quarentena obrigatorio';
    END IF;

    SELECT *
    INTO v_doc
    FROM public.anexos_documentos d
    WHERE d.id = p_documento_id
      AND d.excluido_em IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'documento nao encontrado ou excluido' USING ERRCODE = 'P0002';
    END IF;

    IF v_doc.enviado_por <> v_actor_id AND v_actor_papel <> 'admin' THEN
        RAISE EXCEPTION 'permissao insuficiente para quarentenar este upload' USING ERRCODE = '42501';
    END IF;

    IF v_doc.status_upload <> 'pendente' THEN
        RAISE EXCEPTION 'somente uploads pendentes podem entrar em quarentena';
    END IF;

    PERFORM set_config('app.allow_upload_status_transition', 'true', true);

    UPDATE public.anexos_documentos
    SET status_upload = 'quarentena'
    WHERE public.anexos_documentos.id = p_documento_id;

    PERFORM set_config('app.allow_upload_status_transition', 'false', true);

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
        'rejeitar_upload_quarentena',
        'anexos_documentos',
        v_doc.id,
        v_doc.cliente_id,
        v_doc.caso_id,
        false,
        jsonb_build_object(
            'schema_version', 1,
            'motivo', btrim(p_motivo),
            'mime_type', v_doc.mime_type
        )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.soft_delete_atualizacao_chat(
    p_chat_id UUID,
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
        RAISE EXCEPTION 'permissao insuficiente para excluir atualizacao' USING ERRCODE = '42501';
    END IF;

    IF p_motivo IS NULL OR char_length(btrim(p_motivo)) < 3 THEN
        RAISE EXCEPTION 'motivo de exclusao obrigatorio';
    END IF;

    PERFORM set_config('app.allow_soft_delete', 'true', true);

    UPDATE public.atualizacoes_chat
    SET excluido_em = v_now,
        excluido_por = v_actor_id
    WHERE id = p_chat_id
      AND excluido_em IS NULL
    RETURNING cliente_id, caso_id INTO v_cliente_id, v_caso_id;

    PERFORM set_config('app.allow_soft_delete', 'false', true);

    IF v_cliente_id IS NULL THEN
        RAISE EXCEPTION 'atualizacao nao encontrada ou ja excluida' USING ERRCODE = 'P0002';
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
        'soft_delete_chat',
        'atualizacoes_chat',
        p_chat_id,
        v_cliente_id,
        v_caso_id,
        true,
        jsonb_build_object('schema_version', 1, 'motivo', btrim(p_motivo))
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.soft_delete_documento(
    p_documento_id UUID,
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
        RAISE EXCEPTION 'permissao insuficiente para excluir documento' USING ERRCODE = '42501';
    END IF;

    IF p_motivo IS NULL OR char_length(btrim(p_motivo)) < 3 THEN
        RAISE EXCEPTION 'motivo de exclusao obrigatorio';
    END IF;

    PERFORM set_config('app.allow_soft_delete', 'true', true);

    UPDATE public.anexos_documentos
    SET excluido_em = v_now,
        excluido_por = v_actor_id,
        status_upload = 'excluido'
    WHERE id = p_documento_id
      AND excluido_em IS NULL
    RETURNING cliente_id, caso_id INTO v_cliente_id, v_caso_id;

    PERFORM set_config('app.allow_soft_delete', 'false', true);

    IF v_cliente_id IS NULL THEN
        RAISE EXCEPTION 'documento nao encontrado ou ja excluido' USING ERRCODE = 'P0002';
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
        'soft_delete_documento',
        'anexos_documentos',
        p_documento_id,
        v_cliente_id,
        v_caso_id,
        true,
        jsonb_build_object('schema_version', 1, 'motivo', btrim(p_motivo))
    );
END;
$$;

-- Atualiza soft_delete_cliente e soft_delete_caso para cascatear logicamente chat e anexos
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

    UPDATE public.anexos_documentos
    SET excluido_em = v_now,
        excluido_por = v_actor_id,
        status_upload = 'excluido'
    WHERE caso_id = p_caso_id
      AND excluido_em IS NULL;

    UPDATE public.atualizacoes_chat
    SET excluido_em = v_now,
        excluido_por = v_actor_id
    WHERE caso_id = p_caso_id
      AND excluido_em IS NULL;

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

-- Restricao estrita de funcoes trigger e concessao de RPCs apenas para authenticated
REVOKE ALL ON FUNCTION public.validate_atualizacoes_chat_write() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_anexos_documentos_write() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.listar_atualizacoes_chat(UUID, UUID, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listar_documentos_operacionais(UUID, UUID, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.confirmar_upload_documento(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.quarentenar_upload_documento(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.soft_delete_atualizacao_chat(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.soft_delete_documento(UUID, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.listar_atualizacoes_chat(UUID, UUID, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.listar_documentos_operacionais(UUID, UUID, TEXT, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirmar_upload_documento(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.quarentenar_upload_documento(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.soft_delete_atualizacao_chat(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.soft_delete_documento(UUID, TEXT) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Bucket Privado e Policies de RLS em storage.objects
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
)
VALUES (
    'documentos-privados',
    'documentos-privados',
    false,
    52428800,
    ARRAY['application/pdf', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 52428800,
    allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png'];

DROP POLICY IF EXISTS documentos_privados_insert ON storage.objects;
CREATE POLICY documentos_privados_insert
    ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'documentos-privados'
        AND private.is_active_colaborador()
        AND EXISTS (
            SELECT 1
            FROM public.anexos_documentos d
            JOIN public.clientes cl ON cl.id = d.cliente_id
            LEFT JOIN public.casos_previdenciarios ca ON ca.id = d.caso_id
            WHERE d.bucket_nome = 'documentos-privados'
              AND d.chave_arquivo = name
              AND d.status_upload = 'pendente'
              AND d.excluido_em IS NULL
              AND d.criado_por = private.current_colaborador_id()
              AND cl.excluido_em IS NULL
              AND (d.caso_id IS NULL OR ca.excluido_em IS NULL)
        )
    );

DROP POLICY IF EXISTS documentos_privados_select ON storage.objects;
CREATE POLICY documentos_privados_select
    ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'documentos-privados'
        AND private.is_active_colaborador()
        AND EXISTS (
            SELECT 1
            FROM public.anexos_documentos d
            JOIN public.clientes cl ON cl.id = d.cliente_id
            LEFT JOIN public.casos_previdenciarios ca ON ca.id = d.caso_id
            WHERE d.bucket_nome = 'documentos-privados'
              AND d.chave_arquivo = name
              AND d.excluido_em IS NULL
              AND cl.excluido_em IS NULL
              AND (d.caso_id IS NULL OR ca.excluido_em IS NULL)
              AND (
                  d.status_upload = 'disponivel'
                  OR (
                      d.status_upload = 'pendente'
                      AND d.criado_por = private.current_colaborador_id()
                  )
              )
        )
    );

DROP POLICY IF EXISTS documentos_privados_delete ON storage.objects;
CREATE POLICY documentos_privados_delete
    ON storage.objects
    FOR DELETE
    TO authenticated
    USING (
        bucket_id = 'documentos-privados'
        AND private.is_active_colaborador()
        AND EXISTS (
            SELECT 1
            FROM public.anexos_documentos d
            WHERE d.bucket_nome = 'documentos-privados'
              AND d.chave_arquivo = name
              AND d.status_upload IN ('pendente', 'quarentena')
              AND (
                  d.criado_por = private.current_colaborador_id()
                  OR private.current_colaborador_papel() = 'admin'
              )
        )
    );
