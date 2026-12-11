-- Migration 008: Hardening da Fatia 3 (A1, A2, M1)
-- Corrige listagem de documentos do dossie geral do cliente (caso_id IS NULL),
-- restringe UPDATE em atualizacoes_chat estritamente a coluna fixada e alinha RLS de pendentes para admin.

-- ---------------------------------------------------------------------------
-- 1. [A1] Incluir documentos do dossie geral do cliente (caso_id IS NULL) na listagem
-- ---------------------------------------------------------------------------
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
      AND (p_caso_id IS NULL OR d.caso_id = p_caso_id OR d.caso_id IS NULL)
      AND (v_cat IS NULL OR d.categoria_documento = v_cat)
      AND (d.caso_id IS NULL OR ca.excluido_em IS NULL)
    ORDER BY d.criado_em DESC
    LIMIT v_limit OFFSET v_offset;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. [A2] Imutabilidade explicita + Grant por coluna em atualizacoes_chat
-- ---------------------------------------------------------------------------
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

REVOKE ALL ON FUNCTION public.validate_atualizacoes_chat_write() FROM PUBLIC, anon, authenticated;

REVOKE UPDATE ON public.atualizacoes_chat FROM authenticated;
GRANT UPDATE (fixada) ON public.atualizacoes_chat TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. [M1] Alinhamento de RLS de uploads pendentes para papel admin
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS anexos_select_ativos ON public.anexos_documentos;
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
                AND (
                    criado_por = private.current_colaborador_id()
                    OR private.current_colaborador_papel() = 'admin'
                )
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
                      AND (
                          d.criado_por = private.current_colaborador_id()
                          OR private.current_colaborador_papel() = 'admin'
                      )
                  )
              )
        )
    );
