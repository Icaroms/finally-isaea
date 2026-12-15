-- Migration 014: RPC em lote para exibicao de CPF e Senha Gov.br na tabela Base de Clientes (estritamente MFA aal2 + auditoria)

CREATE OR REPLACE FUNCTION public.obter_dados_sensiveis_lote_aal2(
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
        colaborador_id,
        papel_no_momento,
        acao,
        entidade,
        sucesso,
        detalhes
    )
    VALUES (
        v_actor_id,
        v_actor_papel,
        'revelar_dados_sensiveis_lote',
        'clientes',
        true,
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
        CASE WHEN v_pode_gov THEN cf.key_version ELSE NULL END
    FROM public.clientes cl
    LEFT JOIN public.clientes_cofre cf
      ON cf.cliente_id = cl.id
    WHERE cl.id = ANY(p_cliente_ids)
      AND cl.excluido_em IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.obter_dados_sensiveis_lote_aal2(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obter_dados_sensiveis_lote_aal2(UUID[]) TO authenticated;
