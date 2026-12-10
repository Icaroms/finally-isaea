# Sistema Web de Gestão e Atendimento Previdenciário (`finally-isaea`)

Plataforma web interna para escritórios previdenciários construída em arquitetura de **Monólito Modular Fullstack**, com foco em segurança de dados sensíveis (LGPD — Art. 5º, II e Art. 11), rastreabilidade jurídica e evolução por **Fatias Verticais**.

- **Repositório remoto:** https://github.com/Icaroms/finally-isaea
- **Estruturação e parecer técnico inicial:** [docs/00-estruturacao-e-parecer-critico.md](./docs/00-estruturacao-e-parecer-critico.md)

## Stack Alvo

- **Frontend / BFF:** Next.js (App Router), TypeScript, Tailwind CSS, Zod
- **Banco e Auth:** PostgreSQL via Supabase (SQL puro versionado com Supabase CLI, `@supabase/ssr` com cookies `HttpOnly`, RLS real)
- **Storage Privado:** Interface `StorageService` (S3-compatible: Supabase Storage na Fase 1, migração opcional para Cloudflare R2 sob gatilho de uso)
- **Testes:** `supabase test db` (pgTAP) / Vitest / Playwright

## Estrutura do Repositório

```text
finally-isaea/
├── .env.example              # Contrato de variáveis de ambiente (sem segredos)
├── docs/                     # Documentação viva e ADRs (docs/adr/)
└── scripts/                  # Scripts PowerShell para worktrees, limpeza e pré-publicação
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
