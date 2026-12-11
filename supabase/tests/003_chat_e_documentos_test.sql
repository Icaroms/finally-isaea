-- Testes pgTAP: Chat/Timeline Interna, Anexos Documentos, Storage RLS e Matriz Negativa
-- Executar via: supabase test db

BEGIN;

SELECT plan(24);

DO $$
DECLARE
    v_admin_auth UUID := '14444444-4444-4444-8444-444444444444';
    v_adv_auth UUID := '15555555-5555-4555-8555-555555555555';
    v_estag_auth UUID := '16666666-6666-4666-8666-666666666666';
    v_inativo_auth UUID := '17777777-7777-4777-8777-777777777771';
    v_admin_id UUID := '1ddd4444-4444-4444-8444-444444444444';
    v_adv_id UUID := '1eee5555-5555-4555-8555-555555555555';
    v_estag_id UUID := '1fff6666-6666-4666-8666-666666666666';
    v_inativo_id UUID := '1eee7777-7777-4777-8777-777777777771';
    v_cliente_id UUID := '27777777-7777-4777-8777-777777777777';
    v_caso_id UUID := '28888888-8888-4888-8888-888888888888';
    v_chat_id UUID := '29999999-9999-4999-8999-999999999999';
    v_doc_id UUID := '2aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    v_doc_geral_id UUID := '2ccccccc-cccc-4ccc-8ccc-cccccccccccc';
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
    VALUES
        (v_admin_auth, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.chat.teste@exemplo.local', '', now(), now(), now()),
        (v_adv_auth, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'adv.chat.teste@exemplo.local', '', now(), now(), now()),
        (v_estag_auth, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'estag.chat.teste@exemplo.local', '', now(), now(), now()),
        (v_inativo_auth, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inativo.chat.teste@exemplo.local', '', now(), now(), now())
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.colaboradores (id, auth_user_id, nome_completo, email, papel, status)
    VALUES
        (v_admin_id, v_admin_auth, 'Admin Chat Teste', 'admin.chat.teste@exemplo.local', 'admin', 'ativo'),
        (v_adv_id, v_adv_auth, 'Advogado Chat Teste', 'adv.chat.teste@exemplo.local', 'advogado', 'ativo'),
        (v_estag_id, v_estag_auth, 'Estagiario Chat Teste', 'estag.chat.teste@exemplo.local', 'estagiario', 'ativo')
    ON CONFLICT (auth_user_id) DO NOTHING;

    INSERT INTO public.colaboradores (id, auth_user_id, nome_completo, email, papel, status, desativado_em, desativado_por)
    VALUES
        (v_inativo_id, v_inativo_auth, 'Inativo Chat Teste', 'inativo.chat.teste@exemplo.local', 'advogado', 'inativo', now(), v_adv_id)
    ON CONFLICT (auth_user_id) DO NOTHING;

    INSERT INTO public.clientes (id, nome_completo, cpf, criado_por)
    VALUES (v_cliente_id, 'Segurado Chat Doc Teste', '52998224725', v_adv_id);

    INSERT INTO public.casos_previdenciarios (id, cliente_id, titulo, especie_beneficio, esfera, status, responsavel_id, criado_por)
    VALUES (v_caso_id, v_cliente_id, 'Auxilio Teste Documentos', 'B31_auxilio_incapacidade', 'administrativo_inss', 'em_analise', v_adv_id, v_adv_id);

    INSERT INTO public.atualizacoes_chat (id, cliente_id, caso_id, mensagem, tipo_evento, fixada, criado_por)
    VALUES (v_chat_id, v_cliente_id, v_caso_id, 'Nota interna inicial de teste', 'nota_interna', false, v_adv_id);

    INSERT INTO public.anexos_documentos (
        id, cliente_id, caso_id, atualizacao_id, provedor, bucket_nome,
        chave_arquivo, nome_original, categoria_documento, mime_type,
        tamanho_bytes, sha256_hash, status_upload, enviado_por, criado_por
    )
    VALUES
    (
        v_doc_id, v_cliente_id, v_caso_id, v_chat_id, 'supabase', 'documentos-privados',
        'clientes/27777777-7777-4777-8777-777777777777/3bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.pdf',
        'cnis_sintetico.pdf', 'cnis', 'application/pdf', 2048,
        repeat('a', 64), 'pendente', v_adv_id, v_adv_id
    ),
    (
        v_doc_geral_id, v_cliente_id, NULL, NULL, 'supabase', 'documentos-privados',
        'clientes/27777777-7777-4777-8777-777777777777/3ddddddd-dddd-4ddd-8ddd-dddddddddddd.png',
        'rg_cliente.png', 'identificacao', 'image/png', 1024,
        repeat('c', 64), 'pendente', v_adv_id, v_adv_id
    );

    INSERT INTO storage.objects (bucket_id, name, owner, metadata)
    VALUES
        ('documentos-privados', 'clientes/27777777-7777-4777-8777-777777777777/3bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.pdf', v_adv_auth, '{}'::jsonb),
        ('documentos-privados', 'clientes/27777777-7777-4777-8777-777777777777/3ddddddd-dddd-4ddd-8ddd-dddddddddddd.png', v_adv_auth, '{}'::jsonb)
    ON CONFLICT DO NOTHING;
END;
$$;

-- 1..8. Anon bloqueado em tabelas e nas 6 RPCs
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT count(*) FROM public.atualizacoes_chat$$, '42501', NULL, '1: anon nao le atualizacoes_chat');
SELECT throws_ok($$SELECT count(*) FROM public.anexos_documentos$$, '42501', NULL, '2: anon nao le anexos_documentos');
SELECT throws_ok($$SELECT * FROM public.listar_atualizacoes_chat('27777777-7777-4777-8777-777777777777')$$, '42501', NULL, '3: anon nao executa listar_atualizacoes_chat');
SELECT throws_ok($$SELECT * FROM public.listar_documentos_operacionais('27777777-7777-4777-8777-777777777777')$$, '42501', NULL, '4: anon nao executa listar_documentos_operacionais');
SELECT throws_ok($$SELECT * FROM public.confirmar_upload_documento('2aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$$, '42501', NULL, '5: anon nao executa confirmar_upload_documento');
SELECT throws_ok($$SELECT public.quarentenar_upload_documento('2aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'anon')$$, '42501', NULL, '6: anon nao executa quarentenar_upload_documento');
SELECT throws_ok($$SELECT public.soft_delete_atualizacao_chat('29999999-9999-4999-8999-999999999999', 'anon')$$, '42501', NULL, '7: anon nao executa soft_delete_atualizacao_chat');
SELECT throws_ok($$SELECT public.soft_delete_documento('2aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'anon')$$, '42501', NULL, '8: anon nao executa soft_delete_documento');
RESET ROLE;

-- 9. Bucket documentos-privados criado e privado
SELECT is((SELECT public FROM storage.buckets WHERE id = 'documentos-privados'), false, '9: bucket documentos-privados e privado');

-- 10..13. Estagiario nao ve pendentes (tabela nem storage.objects), nao confirma nem exclui
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"16666666-6666-4666-8666-666666666666","role":"authenticated","aal":"aal1"}', true);

SELECT is((SELECT count(*)::int FROM public.anexos_documentos WHERE id = '2aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 0, '10: pendente oculto na tabela para terceiros nao admin');
SELECT is((SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'documentos-privados' AND name LIKE 'clientes/27777777-7777-4777-8777-777777777777/%'), 0, '11: objeto pendente oculto no storage.objects para terceiros nao admin');
SELECT throws_ok($$SELECT public.confirmar_upload_documento('2aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$$, '42501', NULL, '12: colaborador nao dono nao confirma upload');
SELECT throws_ok($$SELECT public.soft_delete_documento('2aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'tentativa sem permissao')$$, '42501', NULL, '13: estagiario nao executa soft_delete_documento');

-- 14. Admin enxerga pendente de terceiros para confirmacao/quarentena
SELECT set_config('request.jwt.claims', '{"sub":"14444444-4444-4444-8444-444444444444","role":"authenticated","aal":"aal1"}', true);
SELECT is((SELECT count(*)::int FROM public.anexos_documentos WHERE id = '2aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, '14: admin visualiza pendente de outro colaborador');

-- 15..19. Advogado confirma uploads (inclusive dossie geral caso_id IS NULL), bloqueia adulteracao de chat e testa RPC com caso_id IS NULL
SELECT set_config('request.jwt.claims', '{"sub":"15555555-5555-4555-8555-555555555555","role":"authenticated","aal":"aal1"}', true);

SELECT is((SELECT status_upload FROM public.confirmar_upload_documento('2aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')), 'disponivel', '15: dono do upload confirma documento do caso');
SELECT is((SELECT status_upload FROM public.confirmar_upload_documento('2ccccccc-cccc-4ccc-8ccc-cccccccccccc')), 'disponivel', '16: dono confirma documento geral do cliente (caso_id IS NULL)');

SELECT is((SELECT count(*)::int FROM public.listar_documentos_operacionais('27777777-7777-4777-8777-777777777777', '28888888-8888-4888-8888-888888888888', NULL, 50, 0)), 2, '17: listagem por caso inclui documento do caso e documento geral do cliente');

SELECT throws_ok($$UPDATE public.atualizacoes_chat SET criado_por = '1fff6666-6666-4666-8666-666666666666' WHERE id = '29999999-9999-4999-8999-999999999999'$$, '42501', NULL, '18: UPDATE direto em criado_por de atualizacoes_chat e bloqueado');
SELECT throws_ok($$UPDATE public.anexos_documentos SET status_upload = 'quarentena' WHERE id = '2aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$, '42501', NULL, '19: UPDATE direto em anexos_documentos e bloqueado');

-- 20..22. Soft delete de caso cascateia chat e anexo do caso (mantendo anexo geral do cliente intacto)
SELECT lives_ok($$SELECT public.soft_delete_caso('28888888-8888-4888-8888-888888888888', 'encerramento de teste')$$, '20: soft_delete_caso funciona com chat e anexos ativos');
SELECT is((SELECT count(*)::int FROM public.atualizacoes_chat WHERE caso_id = '28888888-8888-4888-8888-888888888888'), 0, '21: chat do caso fica oculto apos soft_delete_caso');
SELECT is((SELECT count(*)::int FROM public.anexos_documentos WHERE id = '2aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 0, '22: anexo do caso fica oculto apos soft_delete_caso');

-- 23..24. Colaborador inativo nao acessa RPCs de leitura
SELECT set_config('request.jwt.claims', '{"sub":"17777777-7777-4777-8777-777777777771","role":"authenticated","aal":"aal1"}', true);
SELECT is((SELECT count(*)::int FROM public.listar_atualizacoes_chat('27777777-7777-4777-8777-777777777777', NULL, 50, 0)), 0, '23: colaborador inativo recebe 0 linhas no chat');
SELECT is((SELECT count(*)::int FROM public.listar_documentos_operacionais('27777777-7777-4777-8777-777777777777', NULL, NULL, 50, 0)), 0, '24: colaborador inativo recebe 0 linhas em documentos');

RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
