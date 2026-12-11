-- Suite pgTAP: Recepção, Fila Comercial (3 mesas), Indicadores, Extensão de Clientes e Tags de Timeline
BEGIN;

SELECT plan(21);

-- 1. Tabelas novas existem e tem RLS forcado
SELECT has_table('public', 'indicadores', 'tabela indicadores existe');
SELECT has_table('public', 'atendimentos_recepcao', 'tabela atendimentos_recepcao existe');

SELECT is(
    (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE relname = 'indicadores' AND relnamespace = 'public'::regnamespace),
    true,
    'indicadores possui FORCE ROW LEVEL SECURITY'
);

SELECT is(
    (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE relname = 'atendimentos_recepcao' AND relnamespace = 'public'::regnamespace),
    true,
    'atendimentos_recepcao possui FORCE ROW LEVEL SECURITY'
);

-- 2. Privilegios de coluna em clientes preservam revogacao de cpf e concedem novas colunas
SELECT is(
    has_column_privilege('authenticated', 'public.clientes', 'cpf', 'SELECT'),
    false,
    'authenticated continua sem SELECT na coluna cpf'
);

SELECT is(
    has_column_privilege('authenticated', 'public.clientes', 'cid_principal', 'SELECT'),
    true,
    'authenticated possui SELECT em cid_principal'
);

SELECT is(
    has_column_privilege('authenticated', 'public.clientes', 'cadunico_status', 'SELECT'),
    true,
    'authenticated possui SELECT em cadunico_status'
);

-- 3. Coluna tag_atendimento em atualizacoes_chat
SELECT has_column('public', 'atualizacoes_chat', 'tag_atendimento', 'atualizacoes_chat possui tag_atendimento');

-- 4. RPCs novas estao acessiveis a authenticated e revogadas de anon
SELECT is(
    has_function_privilege('anon', 'public.puxar_atendimento_comercial(uuid)', 'EXECUTE'),
    false,
    'anon nao pode executar puxar_atendimento_comercial'
);

SELECT is(
    has_function_privilege('authenticated', 'public.puxar_atendimento_comercial(uuid)', 'EXECUTE'),
    true,
    'authenticated pode executar puxar_atendimento_comercial'
);

SELECT is(
    has_function_privilege('authenticated', 'public.listar_carteira_clientes(text, text, integer, integer)', 'EXECUTE'),
    true,
    'authenticated pode executar listar_carteira_clientes'
);

-- 5. Funcoes de trigger revogadas de authenticated
SELECT is(
    has_function_privilege('authenticated', 'public.validate_atendimentos_recepcao_write()', 'EXECUTE'),
    false,
    'authenticated nao pode executar funcao de trigger validate_atendimentos_recepcao_write'
);

-- 6. Teste funcional ponta a ponta (com dados sinteticos e rollback automatico)
INSERT INTO auth.users (id, email)
VALUES
    ('00000000-0000-4000-8000-000000000901', 'recepcao.pgtap@example.com'),
    ('00000000-0000-4000-8000-000000000902', 'consultor.pgtap@example.com')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.colaboradores (id, auth_user_id, nome_completo, email, papel, status)
VALUES
    ('00000000-0000-4000-8000-000000000911', '00000000-0000-4000-8000-000000000901', 'Recepcao Teste', 'recepcao.pgtap@example.com', 'atendimento', 'ativo'),
    ('00000000-0000-4000-8000-000000000912', '00000000-0000-4000-8000-000000000902', 'Consultor Teste', 'consultor.pgtap@example.com', 'analista', 'ativo');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000901', true);

-- Criar indicador e cliente com novos campos
INSERT INTO public.indicadores (id, nome, telefone)
VALUES ('00000000-0000-4000-8000-000000000921', 'Parceiro Social PGTAP', '11999990000');

INSERT INTO public.clientes (
    id, nome_completo, cpf, data_nascimento, telefone, telefone_tipo,
    cadunico_status, cadunico_ultima_atualizacao, indicador_id,
    cid_principal, cids_secundarios, beneficio_interesse
)
VALUES (
    '00000000-0000-4000-8000-000000000931',
    'MARIA DA SILVA PGTAP',
    '52998224725',
    '1958-04-10',
    '11988887777',
    'titular',
    'possui',
    '2025-05-01',
    '00000000-0000-4000-8000-000000000921',
    'M54.5',
    ARRAY['I10', 'F32.1'],
    'B88_bpc_idoso'
);

-- Criar atendimento na recepcao
INSERT INTO public.atendimentos_recepcao (id, cliente_id, mesa_destino, beneficio_foco, observacao_recepcao)
VALUES (
    '00000000-0000-4000-8000-000000000941',
    '00000000-0000-4000-8000-000000000931',
    'consultor',
    'B88_bpc_idoso',
    'Chegou com laudo medico'
);

-- Duplicidade de cliente ativo na fila e bloqueada pelo indice unico parcial
SELECT throws_ok(
    $$ INSERT INTO public.atendimentos_recepcao (cliente_id, mesa_destino) VALUES ('00000000-0000-4000-8000-000000000931', 'consultor_juridico') $$,
    '23505',
    NULL,
    'cliente nao pode ter dois atendimentos ativos simultaneos na fila'
);

-- Consultor puxa atendimento atomicamente
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000902', true);

SELECT is(
    (SELECT status FROM public.puxar_atendimento_comercial('00000000-0000-4000-8000-000000000941')),
    'em_atendimento',
    'puxar_atendimento_comercial move status para em_atendimento'
);

-- Terceiro nao pode cancelar atendimento em_atendimento alheio
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000901', true);
SELECT throws_ok(
    $$ SELECT public.cancelar_atendimento_recepcao('00000000-0000-4000-8000-000000000941', 'Tentativa indevida') $$,
    '42501',
    NULL,
    'terceiro nao pode cancelar atendimento em_atendimento de outro atendente'
);

SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000902', true);

-- Encaminhamento para a mesma mesa e bloqueado
SELECT throws_ok(
    $$ SELECT * FROM public.finalizar_atendimento_comercial('00000000-0000-4000-8000-000000000941', 'Teste', 'consultor') $$,
    'P0001',
    'nao e possivel encaminhar para a mesma mesa',
    'auto-encaminhamento para a mesma mesa e bloqueado'
);

-- Segundo puxar no mesmo atendimento falha (concorrencia atomica)
SELECT throws_ok(
    $$ SELECT * FROM public.puxar_atendimento_comercial('00000000-0000-4000-8000-000000000941') $$,
    'P0001',
    'atendimento ja foi puxado ou encerrado',
    'segundo puxar concorrente falha com P0001'
);

-- Finalizar com encaminhamento para consultor_juridico gera nova ficha na mesma visita
SELECT is(
    (SELECT (status = 'atendido' AND encaminhado_id IS NOT NULL)
     FROM public.finalizar_atendimento_comercial(
         '00000000-0000-4000-8000-000000000941',
         'Triagem concluida, encaminhar ao juridico',
         'consultor_juridico'
     )),
    true,
    'finalizar_atendimento_comercial conclui e encaminha para nova mesa'
);

-- Carteira de clientes retorna o cliente uma unica vez com beneficio_interesse e indicador_nome
SELECT is(
    (SELECT count(*) FROM public.listar_carteira_clientes('MARIA DA SILVA PGTAP', 'B88_bpc_idoso', 50, 0)),
    1::bigint,
    'listar_carteira_clientes filtra por beneficio e retorna cliente unico'
);

-- Chat com tag pagamento funciona e e retornado na RPC
INSERT INTO public.atualizacoes_chat (cliente_id, mensagem, tipo_evento, tag_atendimento)
VALUES (
    '00000000-0000-4000-8000-000000000931',
    'Cliente compareceu para pagamento da parcela',
    'atendimento_cliente',
    'pagamento'
);

SELECT is(
    (SELECT tag_atendimento FROM public.listar_atualizacoes_chat('00000000-0000-4000-8000-000000000931', NULL, 10, 0) LIMIT 1),
    'pagamento',
    'listar_atualizacoes_chat retorna tag_atendimento corretamente'
);

-- CID-10 invalido e bloqueado pela check constraint
SELECT throws_ok(
    $$ UPDATE public.clientes SET cid_principal = 'INVALIDO' WHERE id = '00000000-0000-4000-8000-000000000931' $$,
    '23514',
    NULL,
    'CID-10 invalido bloqueado por CHECK constraint'
);

SELECT * FROM finish();
ROLLBACK;
