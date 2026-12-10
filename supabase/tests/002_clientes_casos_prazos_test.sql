-- Testes pgTAP: Clientes 1:N Casos, Prazos, Soft Delete via RPC e Matriz Negativa RLS
-- Executar via: supabase test db

BEGIN;

SELECT plan(18);

DO $$
DECLARE
    v_adv_auth UUID := '55555555-5555-4555-8555-555555555555';
    v_estag_auth UUID := '66666666-6666-4666-8666-666666666666';
    v_inativo_auth UUID := '77777777-7777-4777-8777-777777777771';
    v_adv_id UUID := 'eeee5555-5555-4555-8555-555555555555';
    v_estag_id UUID := 'ffff6666-6666-4666-8666-666666666666';
    v_inativo_id UUID := 'eeee7777-7777-4777-8777-777777777771';
    v_cliente_id UUID := '77777777-7777-4777-8777-777777777777';
    v_caso1_id UUID := '88888888-8888-4888-8888-888888888888';
    v_caso2_id UUID := '99999999-9999-4999-8999-999999999999';
    v_prazo_id UUID := '12121212-1212-4212-8212-121212121212';
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
    VALUES
        (v_adv_auth, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'adv.teste@exemplo.local', '', now(), now(), now()),
        (v_estag_auth, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'estag2.teste@exemplo.local', '', now(), now(), now()),
        (v_inativo_auth, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inativo2.teste@exemplo.local', '', now(), now(), now())
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.colaboradores (id, auth_user_id, nome_completo, email, papel, status)
    VALUES
        (v_adv_id, v_adv_auth, 'Advogado Teste Sintetico', 'adv.teste@exemplo.local', 'advogado', 'ativo'),
        (v_estag_id, v_estag_auth, 'Estagiario 2 Teste', 'estag2.teste@exemplo.local', 'estagiario', 'ativo')
    ON CONFLICT (auth_user_id) DO NOTHING;

    INSERT INTO public.colaboradores (id, auth_user_id, nome_completo, email, papel, status, desativado_em, desativado_por)
    VALUES
        (v_inativo_id, v_inativo_auth, 'Desligado 2 Teste', 'inativo2.teste@exemplo.local', 'advogado', 'inativo', now(), v_adv_id)
    ON CONFLICT (auth_user_id) DO NOTHING;

    INSERT INTO public.clientes (id, nome_completo, cpf, criado_por)
    VALUES (v_cliente_id, 'Segurado Ficticio Teste', '11144477735', v_adv_id);

    INSERT INTO public.casos_previdenciarios (id, cliente_id, titulo, especie_beneficio, esfera, status, responsavel_id, criado_por)
    VALUES
        (v_caso1_id, v_cliente_id, 'Auxilio Incapacidade Inicial', 'B31_auxilio_incapacidade', 'administrativo_inss', 'em_exigencia', v_adv_id, v_adv_id),
        (v_caso2_id, v_cliente_id, 'Planejamento Aposentadoria', 'B41_aposentadoria_idade', 'administrativo_inss', 'em_analise', v_adv_id, v_adv_id);

    INSERT INTO public.prazos_eventos (id, caso_id, cliente_id, tipo, titulo, data_limite, responsavel_id, criado_por)
    VALUES (v_prazo_id, v_caso1_id, v_cliente_id, 'exigencia_inss', 'Cumprir exigencia CNIS', current_date + 10, v_adv_id, v_adv_id);
END;
$$;

-- 1 e 2. Anon bloqueado em tabelas e RPCs
SET LOCAL ROLE anon;
SELECT throws_ok(
    $$SELECT count(*) FROM public.clientes$$,
    '42501',
    NULL,
    '1: anon nao le clientes'
);
SELECT throws_ok(
    $$SELECT public.soft_delete_cliente('77777777-7777-4777-8777-777777777777', 'anon')$$,
    '42501',
    NULL,
    '2: anon nao executa soft_delete_cliente'
);
RESET ROLE;

-- 3. Authenticated nao consegue ler coluna cpf bruta
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated","aal":"aal1"}', true);

SELECT throws_ok(
    $$SELECT cpf FROM public.clientes$$,
    '42501',
    NULL,
    '3: authenticated nao tem privilegio SELECT na coluna cpf'
);

-- 4. Mesmo cliente suporta multiplos casos (1:N) e trigger sincronizou prazo_fatal
SELECT is(
    (SELECT count(*)::int FROM public.casos_previdenciarios WHERE cliente_id = '77777777-7777-4777-8777-777777777777'),
    2,
    '4: cliente unico suporta multiplos casos previdenciarios'
);

SELECT is(
    (SELECT prazo_fatal FROM public.casos_previdenciarios WHERE id = '88888888-8888-4888-8888-888888888888'),
    (current_date + 10)::date,
    '5: trigger sincroniza prazo_fatal automaticamente no caso'
);

-- 6. CPF duplicado ativo e bloqueado por indice parcial
SELECT throws_ok(
    $$INSERT INTO public.clientes (nome_completo, cpf) VALUES ('Duplicado', '11144477735')$$,
    '23505',
    NULL,
    '6: indice unico parcial impede CPF duplicado ativo'
);

-- 7. Mutacao direta de cliente_id em caso e bloqueada
SELECT throws_ok(
    $$UPDATE public.casos_previdenciarios SET cliente_id = '00000000-0000-4000-8000-000000000099' WHERE id = '88888888-8888-4888-8888-888888888888'$$,
    'P0001',
    NULL,
    '7: cliente_id do caso e imutavel'
);

-- 8. Atribuicao a responsavel inativo e bloqueada
SELECT throws_ok(
    $$UPDATE public.casos_previdenciarios SET responsavel_id = 'eeee7777-7777-4777-8777-777777777771' WHERE id = '88888888-8888-4888-8888-888888888888'$$,
    'P0001',
    NULL,
    '8: caso nao pode ser atribuido a colaborador inativo'
);

-- 9. Update direto em excluido_em fora da RPC e bloqueado + DELETE fisico bloqueado
SELECT throws_ok(
    $$UPDATE public.casos_previdenciarios SET excluido_em = now(), excluido_por = 'eeee5555-5555-4555-8555-555555555555' WHERE id = '88888888-8888-4888-8888-888888888888'$$,
    '42501',
    NULL,
    '9: soft delete direto fora da RPC controlada e bloqueado'
);

SELECT throws_ok(
    $$DELETE FROM public.clientes WHERE id = '77777777-7777-4777-8777-777777777777'$$,
    '42501',
    NULL,
    '10: DELETE fisico e bloqueado em clientes'
);

-- 11. Colaborador inativo nao enxerga clientes nem casos
SELECT set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777771","role":"authenticated","aal":"aal1"}', true);
SELECT is(
    (SELECT count(*)::int FROM public.clientes),
    0,
    '11: colaborador inativo nao enxerga clientes'
);

-- 12 e 13. Estagiario nao pode excluir nem atualizar clientes
SELECT set_config('request.jwt.claims', '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated","aal":"aal1"}', true);

SELECT throws_ok(
    $$SELECT public.soft_delete_cliente('77777777-7777-4777-8777-777777777777', 'Teste nao autorizado')$$,
    '42501',
    NULL,
    '12: estagiario nao pode excluir cliente via RPC'
);

SELECT is(
    (SELECT count(*)::int FROM (
        SELECT id FROM public.clientes WHERE id = '77777777-7777-4777-8777-777777777777'
    ) x),
    1,
    '13: estagiario ativo continua lendo cliente para consulta operacional'
);

-- 14 a 16. Advogado exclui caso com prazo ativo via RPC sem erro C1 e prazo some da leitura
SELECT set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated","aal":"aal1"}', true);

SELECT lives_ok(
    $$SELECT public.soft_delete_caso('88888888-8888-4888-8888-888888888888', 'Caso encerrado com prazo ativo')$$,
    '14: advogado executa soft_delete_caso com prazo ativo vinculado (C1 corrigido)'
);

SELECT is(
    (SELECT count(*)::int FROM public.prazos_eventos WHERE caso_id = '88888888-8888-4888-8888-888888888888'),
    0,
    '15: prazos do caso excluido ficam ocultos via RLS'
);

-- 16 a 18. Advogado exclui cliente via RPC, auditoria e gravada e CPF fica liberado
SELECT lives_ok(
    $$SELECT public.soft_delete_cliente('77777777-7777-4777-8777-777777777777', 'Cadastro incorreto')$$,
    '16: advogado executa soft_delete_cliente via RPC'
);

SELECT lives_ok(
    $$INSERT INTO public.clientes (nome_completo, cpf) VALUES ('Segurado Recadastrado', '11144477735')$$,
    '17: apos soft delete do cliente, mesmo CPF pode ser recadastrado como ativo'
);

RESET ROLE;
SELECT set_config('request.jwt.claims', NULL, true);

SELECT ok(
    (SELECT count(*)::int FROM public.logs_auditoria WHERE acao IN ('soft_delete_caso', 'soft_delete_cliente')) = 2,
    '18: logs_auditoria registrou ambas as exclusoes logicas na transacao'
);

SELECT * FROM finish();

ROLLBACK;
