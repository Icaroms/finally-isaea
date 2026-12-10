# ADR-0002: Autenticação Fechada, Cookies HttpOnly, RLS e Offboarding Imediato

- **Status:** Aceito
- **Data:** 2026-12-10
- **Fase:** Fase 0 — Fundação

## Contexto

Trata-se de uma plataforma interna de escritório previdenciário com dados protegidos pela LGPD (CPF, benefícios, prontuários e laudos médicos). O sistema exige:
- Bloqueio total de cadastro público (*self-signup*).
- Proteção contra vazamento de tokens de sessão no navegador (`localStorage`/`sessionStorage`).
- Garantia de que a camada de banco de dados (RLS) atue como segunda linha de defesa real.
- Bloqueio imediato no desligamento (*offboarding*) de qualquer colaborador, sem depender apenas da expiração natural de tokens JWT *stateless*.

## Decisão

1. **Autenticação Fechada e MFA:**
   - Cadastro público desabilitado na configuração de autenticação; novos colaboradores entram apenas por convite emitido por um `admin` autenticado.
   - **MFA (Autenticação em Dois Fatores)** obrigatório para perfis `admin` desde a Fase 1 (com verificação de nível `aal2` no JWT em políticas administrativas do banco) e recomendado/habilitado para toda a equipe.
   - O bootstrap do primeiro `admin` em ambiente novo ocorre uma única vez por rotina administrativa controlada via CLI/script de provisionamento, devidamente registrada em `logs_auditoria`.
2. **Sessão Segura via BFF (`@supabase/ssr`):**
   - Toda sessão trafega exclusivamente por cookies `HttpOnly`, `Secure` (em HTTPS) e `SameSite=Lax`, com validação de origem/CSRF nas rotas mutáveis.
   - Em **100% das rotas de negócio**, o BFF instancia o cliente Supabase usando a `anon_key` + JWT do cookie do usuário autenticado, preservando `auth.uid()` e as políticas RLS do PostgreSQL.
   - A chave administrativa (`SUPABASE_SERVICE_ROLE_KEY`) tem uso estritamente proibido em rotas de negócio, ficando isolada em `src/infra/supabase/admin.ts` apenas para convite de colaborador, revogação de sessões no offboarding e jobs internos auditados.
   - O registro de auditoria (incluindo tentativas negadas `403` de usuários recém-inativados) ocorre via função RPC controlada `public.registrar_auditoria(...)`, sem liberar `INSERT` direto irrestrito nem expor `service_role` em rotas de negócio.
3. **RLS Desacoplado, Privilégios Mínimos e Sem Recursão:**
   - Privilégios de tabela são revogados de `PUBLIC` e `anon`, concedendo apenas os comandos estritamente necessários para `authenticated` (proibindo `DELETE` e `TRUNCATE` em tabelas de negócio).
   - Políticas RLS não consultam diretamente `public.colaboradores` dentro da própria tabela (evitando recursão infinita) nem replicam `auth.uid()` cru em todas as tabelas.
   - Todas as políticas utilizam funções helper centralizadas com `SECURITY DEFINER` e `SET search_path = ''` (qualificando explicitamente `public` e `auth`, mitigando *shadowing* de `pg_temp`):
     - `public.current_colaborador_id()` (somente colaborador `'ativo'`)
     - `public.is_active_colaborador()`
     - `public.current_colaborador_papel()` (somente colaborador `'ativo'`)
   - Leitura direta da tabela `public.colaboradores` é restrita ao próprio colaborador ou a `admin` (`aal2`); listagens para atribuição de casos utilizam resumo mínimo apenas de colaboradores ativos (`id`, `nome_completo`, `papel`).
4. **Offboarding Imediato e Proteção Contra Lockout:**
   - Desativar um colaborador altera `colaboradores.status` para `'inativo'` (registrando `desativado_em` e `desativado_por`), revoga sessões/refresh tokens via rotina administrativa e registra evento em `logs_auditoria`.
   - Triggers de integridade impedem alterar `auth_user_id` ou desativar/rebaixar o último `admin` ativo do escritório.
   - Como todas as políticas RLS exigem `public.is_active_colaborador() = true`, qualquer requisição subsequente com JWT ainda não expirado é bloqueada imediatamente no PostgreSQL.

## Alternativas Descartadas

1. **Backend usando `service_role` ou role com `BYPASSRLS`:** Anula a proteção do RLS no PostgreSQL; qualquer falha de autorização na API exporia toda a base de clientes.
2. **Tokens armazenados no browser (`localStorage`) + client-side direto no Supabase:** Aumenta superfície de ataque XSS e dificulta auditoria centralizada de leituras e downloads sensíveis.

## Consequências e Critério de Revisão

- **Positivas:** Defesa em profundidade real (BFF + RLS), proteção imediata no desligamento de colaboradores e menor acoplamento ao provedor de autenticação graças às funções helper SQL.
- **Trade-offs:** Necessidade de manter testes negativos automatizados de RLS no CI para cada nova tabela ou política criada.
- **Critério de Revisão:** Caso o projeto migre de Supabase Auth para outro provedor OIDC no futuro, basta adaptar a resolução interna de `public.current_colaborador_id()` sem reescrever as políticas RLS das tabelas de negócio.
