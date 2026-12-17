-- Migration 018: Cache estruturado da analise de IA por documento
-- Evita reanalises repetidas do mesmo arquivo e viabiliza auditoria em lote + geracao de ZIP organizado.

ALTER TABLE public.anexos_documentos
  ADD COLUMN IF NOT EXISTS ia_analise_json JSONB,
  ADD COLUMN IF NOT EXISTS ia_analisado_em TIMESTAMPTZ;

-- ---------------------------------------------------------------------------
-- 1. RPC para salvar resultado da analise IA em documento disponivel
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.salvar_analise_ia_documento(
    p_documento_id UUID,
    p_analise JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT private.is_active_colaborador() THEN
        RAISE EXCEPTION 'Acesso negado: colaborador inativo.'
            USING ERRCODE = '42501';
    END IF;

    IF p_analise IS NULL OR jsonb_typeof(p_analise) <> 'object' THEN
        RAISE EXCEPTION 'Analise invalida.'
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.anexos_documentos
       SET ia_analise_json = p_analise,
           ia_analisado_em = now(),
           atualizado_em = now()
     WHERE id = p_documento_id
       AND excluido_em IS NULL
       AND status_upload = 'disponivel';
END;
$$;

REVOKE ALL ON FUNCTION public.salvar_analise_ia_documento(UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.salvar_analise_ia_documento(UUID, JSONB) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Atualiza listar_documentos_operacionais para retornar ia_analise_json e ia_analisado_em
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.listar_documentos_operacionais(UUID, UUID, TEXT, INTEGER, INTEGER);

CREATE FUNCTION public.listar_documentos_operacionais(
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
    atualizado_em TIMESTAMPTZ,
    ia_analise_json JSONB,
    ia_analisado_em TIMESTAMPTZ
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
        d.atualizado_em,
        d.ia_analise_json,
        d.ia_analisado_em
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

REVOKE ALL ON FUNCTION public.listar_documentos_operacionais(UUID, UUID, TEXT, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.listar_documentos_operacionais(UUID, UUID, TEXT, INTEGER, INTEGER) TO authenticated;
