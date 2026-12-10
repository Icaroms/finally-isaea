-- Testes pgTAP: Fundacao de Identidade, RLS, RPC de Auditoria e Imutabilidade
-- Executar via: supabase test db

BEGIN;

SELECT plan(20);

-- ---------------------------------------------------------------------------
-- Preparacao de massa 100% sintetica para testes (rollback ao final)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
    v_admin_auth UUID := '11111111-1111-4111-8111-111111111111';
    v_estag_auth UUID := '22222222-2222-4222-8222-222222222222';
    v_inativo_auth UUID := '33333333-3333-4333-8333-333333333333';
    v_orfao_auth UUID := '44444444-4444-4444-8444-444444444444';
    v_admin_id UUID := 'aaaa1111-1111-4111-8111-111111111111';
    v_estag_id UUID := 'bbbb2222-2222-4222-8222-222222222222';
    v_inativo_id UUID := 'cccc3333-3333-4333-8333-333333333333';
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
    VALUES
        (v_admin_auth, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.teste@exemplo.local', '', now(), now(), now()),
        (v_estag_auth, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'estagiario.teste@exemplo.local', '', now(), now(), now()),
        (v_inativo_auth, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inativo.teste@exemplo.local', '', now(), now(), now()),
        (v_orfao_auth, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'orfao.teste@exemplo.local', '', now(), now(), now())
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.colaboradores (id, auth_user_id, nome_completo, email, papel, status)
    VALUES
        (v_admin_id, v_admin_auth, 'Admin Teste Sintetico', 'admin.teste@exemplo.local', 'admin', 'ativo'),
        (v_estag_id, v_estag_auth, 'Estagiario Teste Sintetico', 'estagiario.teste@exemplo.local', 'estagiario', 'ativo')
    ON CONFLICT (auth_user_id) DO NOTHING;

    INSERT INTO public.colaboradores (id, auth_user_id, nome_completo, email, papel, status, desativado_em, desativado_por)
    VALUES
        (v_inativo_id, v_inativo_auth, 'Desligado Teste Sintetico', 'inativo.teste@exemplo.local', 'advogado', 'inativo', now(), v_admin_id)
    ON CONFLICT (auth_user_id) DO NOTHING;

    INSERT INTO public.logs_auditoria (
        id, colaborador_id, papel_no_momento, acao, entidade, sucesso, detalhes
    ) VALUES (
        'dddd4444-4444-4444-8444-444444444444',
        v_admin_id,
        'admin',
        'teste_inicializacao',
        'sistema',
        true,
        '{"schema_version":1}'::jsonb
    );
END;
$$;

-- 1. Usuario anon nao pode ler colaboradores (bloqueado por REVOKE de tabela)
SET LOCAL ROLE anon;
SELECT throws_ok(
    $$SELECT count(*) FROM public.colaboradores$$,
    '42501',
    NULL,
    '1: anon recebe permission denied ao tentar ler colaboradores'
);

-- 2. Usuario anon nao pode ler logs_auditoria (bloqueado por REVOKE de tabela)
SELECT throws_ok(
    $$SELECT count(*) FROM public.logs_auditoria$$,
    '42501',
    NULL,
    '2: anon recebe permission denied ao tentar ler logs_auditoria'
);

-- 3. Usuario anon nao pode executar registrar_auditoria
SELECT throws_ok(
    $$SELECT public.registrar_auditoria('teste', 'sistema')$$,
    '42501',
    NULL,
    '3: anon e bloqueado ao chamar registrar_auditoria'
);

RESET ROLE;

-- 4. Usuario authenticated sem registro em colaboradores (JWT orfao) nao le colaboradores
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated","aal":"aal1"}', true);

SELECT is(
    (SELECT count(*)::int FROM public.colaboradores),
    0,
    '4: authenticated sem vinculo em colaboradores nao le colaboradores'
);

-- 5. Colaborador inativo perde acesso imediato a colaboradores
SELECT set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated","aal":"aal1"}', true);

SELECT is(
    (SELECT count(*)::int FROM public.colaboradores),
    0,
    '5: colaborador inativo nao enxerga colaboradores mesmo com JWT valido'
);

-- 6. Colaborador inativo pode registrar tentativa negada (p_sucesso = false), mas nao p_sucesso = true
SELECT lives_ok(
    $$SELECT public.registrar_auditoria('acesso_negado', 'clientes', NULL, NULL, NULL, false)$$,
    '6: colaborador inativo registra evento 403 com sucesso=false'
);

SELECT throws_ok(
    $$SELECT public.registrar_auditoria('leitura_indevida', 'clientes', NULL, NULL, NULL, true)$$,
    '42501',
    NULL,
    '7: colaborador inativo e bloqueado ao registrar evento sucesso=true'
);

-- 8 a 13. Estagiario ativo: menor privilegio e bloqueio de escalacao
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated","aal":"aal1"}', true);

SELECT is(
    (SELECT count(*)::int FROM public.colaboradores),
    1,
    '8: estagiario ativo enxerga apenas o proprio registro em colaboradores'
);

SELECT is(
    (SELECT count(*)::int FROM public.listar_colaboradores_ativos_resumo() WHERE nome_completo = 'Desligado Teste Sintetico'),
    0,
    '9: resumo de colaboradores ativos nao expoe desligados'
);

SELECT throws_ok(
    $$INSERT INTO public.colaboradores (auth_user_id, nome_completo, email, papel, status)
      VALUES ('44444444-4444-4444-8444-444444444444', 'Intruso', 'intruso@exemplo.local', 'admin', 'ativo')$$,
    '42501',
    NULL,
    '10: estagiario nao pode criar novo colaborador'
);

SELECT throws_ok(
    $$UPDATE public.colaboradores SET papel = 'admin' WHERE id = 'bbbb2222-2222-4222-8222-222222222222'$$,
    '42501',
    NULL,
    '11: estagiario nao pode alterar proprio papel para admin'
);

SELECT throws_ok(
    $$TRUNCATE public.colaboradores$$,
    '42501',
    NULL,
    '12: authenticated nao tem privilegio TRUNCATE em colaboradores'
);

SELECT throws_ok(
    $$INSERT INTO public.logs_auditoria (colaborador_id, papel_no_momento, acao, entidade, sucesso)
      VALUES ('aaaa1111-1111-4111-8111-111111111111', 'admin', 'forjado', 'sistema', true)$$,
    '42501',
    NULL,
    '13: estagiario nao pode inserir diretamente em logs_auditoria para forjar identidade'
);

SELECT is(
    (SELECT count(*)::int FROM public.logs_auditoria),
    0,
    '14: estagiario nao tem acesso de leitura a logs_auditoria'
);

-- 15 e 16. Admin com aal1 (sem MFA) nao acessa operacoes administrativas nem logs_auditoria
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","aal":"aal1"}', true);

SELECT is(
    (SELECT count(*)::int FROM public.logs_auditoria),
    0,
    '15: admin sem MFA (aal1) nao consegue ler logs_auditoria'
);

-- 16 e 17. Admin com aal2 (MFA verificado) le logs_auditoria e todos os colaboradores, mas nao desativa ultimo admin
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","aal":"aal2"}', true);

SELECT ok(
    (SELECT count(*)::int FROM public.logs_auditoria) >= 2,
    '16: admin com aal2 consegue ler logs_auditoria'
);

SELECT ok(
    (SELECT count(*)::int FROM public.colaboradores) >= 3,
    '17: admin com aal2 consegue listar todos os colaboradores'
);

SELECT throws_ok(
    $$UPDATE public.colaboradores
      SET status = 'inativo', desativado_em = now(), desativado_por = 'aaaa1111-1111-4111-8111-111111111111'
      WHERE id = 'aaaa1111-1111-4111-8111-111111111111'$$,
    'P0001',
    'cannot deactivate or demote the last active admin',
    '18: sistema impede desativar o ultimo admin ativo'
);

-- 19 e 20. Nem owner/superuser consegue UPDATE ou DELETE em logs_auditoria
RESET ROLE;
SELECT set_config('request.jwt.claims', NULL, true);

SELECT throws_ok(
    $$UPDATE public.logs_auditoria SET acao = 'adulterado' WHERE id = 'dddd4444-4444-4444-8444-444444444444'$$,
    'P0001',
    'logs_auditoria is append-only',
    '19: UPDATE em logs_auditoria falha com excecao append-only'
);

SELECT throws_ok(
    $$DELETE FROM public.logs_auditoria WHERE id = 'dddd4444-4444-4444-8444-444444444444'$$,
    'P0001',
    'logs_auditoria is append-only',
    '20: DELETE em logs_auditoria falha com excecao append-only'
);

SELECT * FROM finish();

ROLLBACK;
