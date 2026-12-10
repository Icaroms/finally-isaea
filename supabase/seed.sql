-- Massa 100% sintetica para ambiente local/desenvolvimento.
-- NUNCA inserir CPFs, nomes de segurados, laudos ou credenciais reais neste arquivo.

INSERT INTO auth.users (
    id,
    instance_id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at
)
VALUES
    ('a0000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@escritorio.local', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
    ('a0000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'advogada@escritorio.local', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
    ('a0000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'analista@escritorio.local', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
    ('a0000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'atendimento@escritorio.local', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
    ('a0000000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'estagiario@escritorio.local', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
    ('a0000000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'desligado@escritorio.local', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.colaboradores (id, auth_user_id, nome_completo, email, papel, status, desativado_em, desativado_por)
VALUES
    ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Administrador Exemplo', 'admin@escritorio.local', 'admin', 'ativo', NULL, NULL),
    ('10000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'Advogada Exemplo', 'advogada@escritorio.local', 'advogado', 'ativo', NULL, NULL),
    ('10000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003', 'Analista Exemplo', 'analista@escritorio.local', 'analista', 'ativo', NULL, NULL),
    ('10000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000004', 'Atendimento Exemplo', 'atendimento@escritorio.local', 'atendimento', 'ativo', NULL, NULL),
    ('10000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000005', 'Estagiario Exemplo', 'estagiario@escritorio.local', 'estagiario', 'ativo', NULL, NULL),
    ('10000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000006', 'Colaborador Desligado', 'desligado@escritorio.local', 'analista', 'inativo', now(), '10000000-0000-4000-8000-000000000001')
ON CONFLICT (auth_user_id) DO NOTHING;
