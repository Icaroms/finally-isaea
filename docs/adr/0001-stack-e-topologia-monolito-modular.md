# ADR-0001: Stack Técnica e Topologia de Monólito Modular

- **Status:** Aceito
- **Data:** 2026-12-10
- **Fase:** Fase 0 — Fundação

## Contexto

O sistema web de gestão e atendimento previdenciário precisa equilibrar velocidade de entrega em ciclos curtos com rigor de segurança (LGPD — dados pessoais sensíveis de saúde e histórico laboral, Art. 5º, II e Art. 11) e ausência de travamento de fornecedor (*vendor lock-in*).

Separar precocemente uma SPA pura e uma API REST independente introduz dois problemas relevantes no início do projeto:
1. Aumenta a complexidade de sessão segura (cookies `HttpOnly` *cross-origin*, proteção CSRF e duplicação de contratos entre frontend e backend).
2. Incentiva o uso de credencial administrativa (`service_role`) ou conexão privilegiada no backend, anulando a segunda barreira de defesa via Row Level Security (RLS) no PostgreSQL.

## Decisão

Adotar a topologia de **Monólito Modular Fullstack (BFF/SSR)** em repositório único simples, com a seguinte stack base:

- **Aplicação Web e BFF:** Next.js (App Router) com TypeScript estrito, Tailwind CSS e validação de contratos com **Zod**.
- **Banco de Dados e Autenticação:** PostgreSQL via Supabase, com esquema, funções, triggers, índices e políticas RLS mantidos em **SQL puro versionado no Git** via Supabase CLI (`supabase/migrations/`), complementados por tipos TypeScript gerados (`supabase gen types typescript`).
- **Organização Interna:** Domínios desacoplados em `src/modules/<dominio>/` (`schemas.ts`, `repository.ts`, `service.ts`, `components/`) e infraestrutura isolada em `src/infra/`. Client Components (`'use client'`) nunca importam o SDK do Supabase diretamente; toda comunicação passa pelo BFF/Server Actions/Route Handlers.
- **Hospedagem Comercial e Serviços Auxiliares:**
  - Aplicação web em provedor compatível com uso comercial desde o início (Cloudflare Workers via OpenNext, Railway ou Fly.io — evitando planos gratuitos restritos a uso não comercial).
  - SMTP transacional dedicado (Resend ou Amazon SES) para convites de colaboradores e fluxos de MFA.
  - Tarefas agendadas (Cron Triggers ou `pg_cron`) para rotinas de manutenção, como expurgo de uploads `pendente` expirados no Storage.
  - Observabilidade estruturada com Sentry e logs sem exposição de PII.

## Alternativas Descartadas

1. **Monorepo multi-pacotes (Turborepo) + SPA + API separada:** Custo de configuração e manutenção desproporcional antes de existirem múltiplos clientes (mobile ou workers independentes) e maior atrito para manter cookies `HttpOnly` + RLS ativos.
2. **ORM gerenciando schema (ex.: Prisma):** Conflita com políticas RLS nativas do PostgreSQL, funções `SECURITY DEFINER`, triggers `append-only`, índices parciais de soft delete e referências a `auth.users`.

## Consequências e Critério de Revisão

- **Positivas:** Contrato único em TypeScript, menor latência entre BFF e dados, preservação integral do RLS por usuário autenticado e portabilidade do schema SQL para qualquer PostgreSQL padrão.
- **Trade-offs:** Disciplina estrita de fronteiras entre módulos (`src/modules/`) para não misturar regras de negócio com UI ou camada de dados.
- **Critério de Revisão:** Reavaliar extração de serviços ou monorepo apenas se surgir processamento assíncrono pesado (ex.: OCR em lote ou geração intensiva de documentos) ou novo cliente dedicado (app móvel).
