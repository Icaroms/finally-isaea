# Sistema Web de Gestão e Atendimento Previdenciário (`finally-isaea`)

Plataforma web interna para escritórios previdenciários construída em arquitetura de **Monólito Modular Fullstack**, com foco em segurança de dados sensíveis (LGPD — Art. 5º, II e Art. 11), rastreabilidade jurídica e evolução por **Fatias Verticais**.

- **Repositório remoto:** https://github.com/Icaroms/finally-isaea
- **Estruturação e parecer técnico inicial:** [docs/00-estruturacao-e-parecer-critico.md](./docs/00-estruturacao-e-parecer-critico.md)
- **Decisões Arquiteturais (ADRs):**
  - [ADR-0001: Stack e Topologia de Monólito Modular](./docs/adr/0001-stack-e-topologia-monolito-modular.md)
  - [ADR-0002: Autenticação Fechada, Cookies HttpOnly e RLS](./docs/adr/0002-autenticacao-fechada-cookies-httponly-e-rls.md)
  - [ADR-0003: Modelagem Clientes vs Casos, Soft Delete e Auditoria](./docs/adr/0003-modelagem-clientes-vs-casos-soft-delete-e-auditoria.md)
  - [ADR-0004: Pipeline Seguro de Documentos e `StorageService`](./docs/adr/0004-pipeline-documentos-direct-to-storage-e-storage-service.md)

## Stack e Interface Base (`GestorPrev`)

- **Frontend / BFF:** Next.js (App Router), TypeScript, Tailwind CSS v4, Zod
- **Design System Base:** tokens semânticos Light/Dark (`src/app/globals.css`), alternância de tema (`src/shared/ui/theme.tsx`), primitivos base (`src/shared/ui/primitives.tsx`) e shell interno com barra lateral colapsável + topo compacto (`src/shared/ui/AppShell.tsx`)
- **Banco e Auth:** PostgreSQL via Supabase (SQL puro versionado com Supabase CLI, `@supabase/ssr` com cookies `HttpOnly`, RLS real)
- **Storage Privado:** Interface `StorageService` (S3-compatible: Supabase Storage na Fase 1, migração opcional para Cloudflare R2 sob gatilho de uso)
- **Testes:** `supabase test db` (pgTAP) / Vitest / Playwright

## Estrutura do Repositório

```text
finally-isaea/
├── .env.example              # Contrato de variáveis de ambiente (sem segredos)
├── .github/workflows/        # Integração Contínua (lint, typecheck, build)
├── docs/                     # Documentação viva e ADRs (docs/adr/)
├── scripts/                  # Scripts PowerShell para worktrees, limpeza e pré-publicação
├── src/                      # Aplicação Next.js App Router (BFF, rotas e infraestrutura)
└── supabase/                 # Migrations SQL puras, testes pgTAP de RLS e seed sintético
```

## Execução Local (Desenvolvimento e Testes)

1. Copie `.env.example` para `.env.local` e preencha `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` do ambiente Staging/Local.
2. Instale as dependências e valide qualidade:

```powershell
npm ci
npm run lint
npm run typecheck
npm run build
npm run dev
```

3. Endpoints e telas disponíveis (Fase 1 + Fase 2 — Fluxo Operacional de Clientes):
   - `GET /api/health` → retorna `200 { "status": "ok" }`
   - `GET /api/me` → retorna `401` sem sessão ou `200` com dados do colaborador ativo via cookie `HttpOnly` e RLS
   - `GET /login` → tela de acesso fechado (sem cadastro público)
   - `GET /clientes` → fluxo operacional principal em 3 abas: **Recepção** (busca rápida / check-in 1-clique, cadastro com nome em CAIXA ALTA, CPF, sugestões visuais por idade, CadÚnico, Indicadores fixos/avulsos, CID-10 e fila com cronômetro), **Comercial** (3 mesas: Consultor, Administradora Principal e Consultor Jurídico com puxar atômico, cronômetros sincronizados e encaminhamento) e **Base de Clientes** (filtro por benefício, mensagens com tags `Pagamento`/`Acerto Financeiro`/`Atendimento` e ficha completa editável)
   - `GET /casos` → tabela operacional de clientes (1:N casos previdenciários), filtros rápidos, busca por Nome/CPF/NB e dossiê lateral com **Prazos/Exigências INSS**, **Timeline Interna** e **Documentos Privados em Split-View (`pdf.js` + imagens)**
   - `GET /mfa` → ativação de TOTP e elevação de sessão para `aal2` (acessível em Configurações no rodapé da barra lateral)
   - `GET /equipe` → gestão de colaboradores com filtro **Ativos** vs **Desligados / Arquivados** (convite, alteração de papel e offboarding imediato; exige `admin` com `aal2`)
   - APIs de domínio:
     - Clientes, Recepção e Indicadores: `/api/clientes`, `/api/clientes/carteira`, `/api/clientes/[id]`, `/api/clientes/[id]/chat`, `/api/clientes/[id]/excluir`, `/api/indicadores`, `/api/atendimentos`, `/api/atendimentos/[id]/puxar`, `/api/atendimentos/[id]/finalizar`, `/api/atendimentos/[id]/cancelar`
     - Casos e Prazos: `/api/casos`, `/api/casos/[id]`, `/api/casos/[id]/excluir`, `/api/casos/[id]/prazos`, `/api/prazos/[id]`, `/api/prazos/[id]/excluir`, `/api/colaboradores/resumo`
     - Timeline Interna e Documentos (`StorageService`): `/api/casos/[id]/chat`, `/api/chat/[id]`, `/api/chat/[id]/excluir`, `/api/casos/[id]/documentos`, `/api/documentos/upload-init`, `/api/documentos/[id]/confirm`, `/api/documentos/[id]/acesso`, `/api/documentos/[id]/excluir`

4. Testes automatizados (Vitest):

```powershell
npm run test
```

5. Provisionamento do primeiro administrador (em ambiente novo com `SUPABASE_SERVICE_ROLE_KEY` via variáveis de ambiente):

```powershell
node scripts/bootstrap-admin.mjs
```

## Fluxo com Git Worktrees

Cada sessão/feature trabalha isolada em um *worktree* irmão (`..\finally-isaea-worktrees\<sessao>`), nunca diretamente na `main`:

```powershell
# Criar worktree para uma sessão (branch sessao/<nome>)
.\scripts\worktree.ps1 -Action new -Name fase-0-fundacao

# Listar worktrees ativos
.\scripts\worktree.ps1 -Action list

# Remover worktree após merge
.\scripts\worktree.ps1 -Action remove -Name fase-0-fundacao
```

## Scripts de Automação (`scripts/`)

- **`scripts/worktree.ps1`**: cria, lista, remove e limpa referências de *worktrees* de sessão.
- **`scripts/clean-temp.ps1`**: remove artefatos temporários e de teste (`coverage`, `playwright-report`, `test-results`, `.next/cache`, `*.tmp`, `*.bak`, `*.log`).
- **`scripts/pre-publish-check.ps1`**: valida ausência de `.env` rastreado, varre arquivos por padrões de segredos, lista worktrees ativos e exibe resumo das alterações antes de publicar.
- **`scripts/cleanup-pending-uploads.mjs`**: expurga uploads com `status_upload = 'pendente'` expirados (> 24h) e respectivos objetos órfãos no Storage com trilha em `logs_auditoria`.
