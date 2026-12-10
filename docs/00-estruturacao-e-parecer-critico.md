# Estruturação do Projeto e Parecer Crítico Consolidado
## Sistema Web de Gestão e Atendimento Previdenciário

> **Base analisada:** `planejamento_de_projeto_sistema_de_gest_o_previdenci_ria.md`  
> **Avaliação técnica multidisciplinar independente:**  
> 1. *Arquitetura de Software e Auditoria LGPD*  
> 2. *Produto e UX Previdenciário*  
> 3. *Engenharia de Plataforma e Entrega*

---

## 1. Diagnóstico Crítico do Planejamento Original

O documento original acerta nos pilares macro (separação entre dados estruturados e arquivos binários, buckets privados, abstração `StorageService`, RLS no PostgreSQL e evolução incremental). Entretanto, a revisão crítica revelou **8 falhas/lacunas estruturais** que precisam ser corrigidas **antes da primeira linha de código**:

| # | Severidade | Problema Encontrado no Plano Original | Correção Obrigatória |
| :--- | :---: | :--- | :--- |
| **1** | **Crítica** | **`clientes` colapsado com `casos` (1:1):** A tabela `clientes` mistura pessoa (`cpf`) com processo (`tipo_beneficio`, `numero_beneficio`, `status`, `responsavel_id`). No previdenciário, 1 segurado possui múltiplos pedidos/benefícios simultâneos ou em cascata (Administrativo INSS → CRPS → Judicial + outro benefício). | Separar desde a Migration 001: **`clientes` (1) → `casos_previdenciarios` (N)**, com `atualizacoes_chat` e `anexos_documentos` referenciando `cliente_id NOT NULL` e `caso_id NULLABLE`. |
| **2** | **Crítica** | **Contradição Cookies `HttpOnly` + Backend vs RLS (`auth.uid()`):** Se o backend usar `service_role` ou role Postgres com `BYPASSRLS`, o RLS é completamente ignorado. Além disso, consultar `colaboradores` dentro da policy da própria tabela gera recursão infinita. | Adotar **Modular Monolith Fullstack (Next.js App Router como BFF)** com `@supabase/ssr` (Cookies `HttpOnly; Secure; SameSite=Lax`) repassando o JWT do usuário em 100% das rotas de negócio + funções `SECURITY DEFINER` (`public.current_colaborador_id()`, `public.is_active_colaborador()`). `service_role` restrito a convite/offboarding. |
| **3** | **Crítica** | **Auditoria LGPD e MFA empurrados para a Fase 2:** Colocar dados médicos (Art. 11 da LGPD) em uso real na Fase 1 sem `logs_auditoria` imutável e sem MFA (mínimo para `admin`) gera passivo legal e retrabalho em todas as rotas. | Trazer **`logs_auditoria` verdadeiramente *append-only*** (`REVOKE UPDATE, DELETE, TRUNCATE` + trigger bloqueante) e **MFA para admins** para a **Fase 1** (gate de piloto com dados reais). |
| **4** | **Alta** | **Prazos Fatais do INSS jogados para a Fase 3 e Chat como "lixão":** Exigências do INSS (30 dias) e datas de perícia são o risco nº 1 do escritório. Sem prazos acionáveis na Fase 1, a equipe não abandona a planilha. | Incluir **Prazos/Exigências/Perícias** (bloco estruturado separado do chat) e **Aba de Documentos** já na **Fase 1**. |
| **5** | **Alta** | **Pipeline de Documentos incompleto e UX de PDF que sabota a LGPD:** Modal fullscreen impede ler CNIS/laudo enquanto digita (forçando download local); Signed URL de 60–180s expira lendo PA de 200 páginas; upload passando por BFF serverless quebra em arquivos de 15–50 MB; restrição apenas a PDF ignora fotos (JPG/PNG) do WhatsApp. | **Upload Direct-to-Storage em 2 etapas** (Signed PUT + `/confirm` validando *magic bytes* e `sha256_hash`), aceitar **PDF + JPG/PNG**, exibir em **Split-View lateral** com `pdf.js` em canvas, headers `no-store`/`nosniff` e renovação autenticada vinculada à sessão ativa. |
| **6** | **Alta** | **Unicidade de CPF quebrada com Soft Delete + conflito de RLS no `UPDATE`:** `UNIQUE(cpf)` impede recadastro após soft delete; `UPDATE ... SET excluido_em = now()` conflita com policy `SELECT ... WHERE excluido_em IS NULL`. | Normalizar `cpf CHAR(11)` + `CHECK` + **índice único parcial** `WHERE excluido_em IS NULL` + executar soft delete via **RPC transacional** que grava auditoria junto. |
| **7** | **Média** | **Ausência de estratégia de testes e de backup do Storage:** Sem testes negativos de RLS no CI, qualquer migration pode vazar dados médicos. Além disso, Supabase Pro faz backup diário do Postgres, mas **não faz backup automático do Storage**. | Incluir **testes negativos de RLS (`supabase test db`/pgTAP + Vitest)** desde o Dia 1 no CI e definir rotina de backup/replicação do Storage + teste de restore antes de produção. |
| **8** | **Média** | **Custos de produção subestimados (US$ 25/mês):** Faltam hospedagem comercial da aplicação (Vercel Hobby proíbe uso comercial), SMTP transacional (Resend/Postmark/SES para convites/MFA) e observabilidade (Sentry). | Orçar realistamente **~US$ 35 a US$ 55/mês** em produção inicial (Supabase Pro US$ 25 + hospedagem comercial Cloudflare Workers/Railway/Fly ~US$ 5–20 + SMTP transacional US$ 0–20 + domínio). |

---

## 2. Veredito: Começar pelo Frontend, Backend ou Banco de Dados?

**Resposta direta:** **Não faça 100% de nenhuma camada antes das outras.**  
O modelo ideal — consenso da revisão técnica multidisciplinar — é:

> **Fase 0: Discovery Relâmpago (3–5 dias com dados fictícios) → Walking Skeleton + Fatias Verticais (sempre na micro-ordem `Banco/RLS → BFF/Contrato → UI → Testes`).**

### Por que NÃO começar em cascata por uma única camada?
- **100% Banco de Dados primeiro:** Risco de construir tabelas, JSONBs e policies especulativas por semanas sem testar com advogados/analistas — e precisar refatorar tudo quando o escritório usar.
- **100% Backend primeiro:** Cria endpoints, filtros e paginações que não combinam com a tabela operacional e o Split-View reais.
- **100% Frontend primeiro (com mocks):** Empurra os maiores riscos técnicos do projeto (Cookies `HttpOnly`, RLS sem bypass, offboarding imediato, upload seguro de PDF) para o final e deforma a modelagem do banco para parecer com a tela (exatamente a causa do erro `clientes` = `casos`).

### Como executar na prática (sequência exata)
1. **Antes do código de produção (3–5 dias — Fase 0):** Validar o fluxo previdenciário com protótipo clicável descartável das **3 telas nucleares** usando **dados fictícios** (zero LGPD) e fechar os **4 ADRs** de arquitetura.
2. **Na implementação técnica (Walking Skeleton + Fatias Verticais):** Dentro da fundação e de cada fatia funcional, a ordem é sempre **de dentro para fora**:
   `1º Banco (Migration SQL + Constraints + RLS + Testes Negativos)` → `2º Backend/BFF (Zod + Service + AuditService + StorageService)` → `3º Frontend (UI operacional desacoplada)` → `4º Teste E2E/Integração`.

---

## 3. Stack e Estrutura de Projeto Recomendadas

### Stack Pragmática (Baixo Atrito + Zero Lock-in Oculto)
- **Aplicação Fullstack (Modular Monolith / BFF):** Next.js (App Router) + TypeScript estrito + Tailwind CSS + Zod.
- **Banco e Auth Inicial:** PostgreSQL via **Supabase** gerenciado 100% por **SQL puro no Supabase CLI (`supabase/migrations/`)** + tipos gerados (`supabase gen types typescript`).
- **Sessão e RLS:** `@supabase/ssr` com cookies `HttpOnly; Secure; SameSite=Lax`, funções SQL `SECURITY DEFINER` desacopladas de `auth.uid()` direto.
- **Storage:** Interface `StorageService` sobre protocolo S3 (Fase 1: Supabase Storage privado → Fase 4 sob gatilho real: Cloudflare R2).
- **Testes:** `supabase test db` (pgTAP) ou Vitest com JWTs reais (RLS/Auditoria) + Vitest (serviços/Zod) + Playwright (4–5 jornadas E2E críticas).
- **Infra Auxiliar:** GitHub Actions (CI) + SMTP transacional (Resend/SES) + Sentry + Hospedagem comercial (Cloudflare Workers via OpenNext, Railway ou Fly.io).

### Estrutura de Pastas (Modular Monolith)
```text
/
├── docs/
│   ├── 00-estruturacao-e-parecer-critico.md
│   ├── adr/                         # ADRs 0001..0004 (decisões travadas na Fase 0)
│   └── ops/                         # Runbooks de backup/restore, incidentes e R2
├── supabase/
│   ├── config.toml
│   ├── seed.sql                     # Massa 100% sintética (5 papéis + 1 inativo)
│   ├── migrations/                  # SQL puro versionado (DDL, RLS, triggers, RPCs)
│   └── tests/                       # Testes negativos de RLS e append-only
├── src/
│   ├── app/                         # Next.js App Router (páginas, layouts, Route Handlers)
│   ├── modules/                     # Domínios desacoplados
│   │   ├── colaboradores/           # schemas.ts, repository.ts, service.ts, components/
│   │   ├── clientes/
│   │   ├── casos/
│   │   ├── prazos/
│   │   ├── chat/
│   │   ├── documentos/
│   │   └── auditoria/
│   ├── infra/
│   │   ├── supabase/                # server.ts (cookie), admin.ts (restrito), types.generated.ts
│   │   ├── storage/                 # storage.interface.ts, supabase.adapter.ts, (futuro r2.adapter.ts)
│   │   ├── mail/                    # adapter SMTP transacional
│   │   └── observability/           # logger estruturado (sem PII) + Sentry
│   └── shared/                      # UI base, validação CPF, datas INSS, erros padronizados
├── tests/
│   ├── integration/                 # Vitest (services, storage, auditoria)
│   └── e2e/                         # Playwright (jornadas críticas)
└── .github/workflows/ci.yml         # Lint + Typecheck + Migrations + RLS Tests + Build
```

---

## 4. Roadmap Estruturado de Etapas (com Definition of Done)

### Fase 0 — Discovery Relâmpago, ADRs e Walking Skeleton *(Semana 1)*
- **Objetivo:** Validar fluxo previdenciário real e eliminar riscos técnicos antes de escalar código.
- **Entregas:**
  - Mapeamento dos 6–8 status reais do escritório e validação com protótipo clicável (dados fictícios) das 3 telas nucleares.
  - Aprovação dos **4 ADRs base** em `docs/adr/` (Stack/BFF, Auth/RLS/Offboarding, Clientes vs Casos + Auditoria, Pipeline Seguro de Documentos).
  - Setup do repositório + Supabase CLI local (Docker) + Staging + CI bloqueante.
  - **Walking Skeleton:** 1 rota autenticada (`/me`) provando de ponta a ponta Login → Cookie `HttpOnly` → BFF → Postgres com RLS ativo.
- **Definition of Done (DoD):** `supabase db reset && supabase test db` verde no CI; cadastro público comprovadamente bloqueado; zero `service_role` em rotas de negócio; deploy contínuo funcionando em Staging.

### Fase 1 — MVP "Mata-Planilha" Operacional e Seguro *(Semanas 2 a 3)*
- **Objetivo:** Colocar 1 carteira piloto (2–3 usuários reais) operando sem planilha paralela e com conformidade LGPD mínima inviolável.
- **Entregas (em 3 Fatias Verticais):**
  - *Fatia 1 (Identidade & Governança):* Gestão de `colaboradores` (convite por admin, offboarding imediato com revogação + RLS, MFA obrigatório para `admin`).
  - *Fatia 2 (Núcleo Previdenciário + Auditoria):* `clientes` (1) → `casos_previdenciarios` (N) com NB, DER, espécie, esfera, responsável e **Prazos Fatais / Exigências INSS**; tabela operacional densa (busca por Nome/CPF/NB e filtros rápidos); `logs_auditoria` *append-only* ativo.
  - *Fatia 3 (Timeline + Documentos em Split-View):* Timeline interna do caso + Aba de Documentos por categoria aceitando **PDF e JPG/PNG** + Upload Direct-to-Storage (`StorageService` + validação de *magic bytes* + `sha256_hash`) + **Split-View lateral** com `pdf.js` e auditoria de leitura.
- **Definition of Done (DoD):** Matriz de testes negativos de RLS (papéis + `inativo` + `anon`) verde no CI; `UPDATE`/`DELETE` em `logs_auditoria` bloqueado no banco; upload de PDF > 15 MB testado sem passar payload pelo BFF; E2E Playwright principal verde; piloto em uso real.

### Fase 2 — Adoção Total, Blindagem LGPD e Produtividade *(Semanas 4 a 6)*
- **Objetivo:** Migrar 100% dos casos ativos do escritório com governança completa e eliminar atritos diários.
- **Entregas:**
  - Refinamento completo dos 5 papéis RBAC (escopo horizontal por carteira/responsável quando necessário; soft delete restrito via RPC).
  - **Checklist Documental por Tipo de Benefício** (`Falta` / `Recebido` / `Validado`) e **Painel "Radar de Prazos"** (próximos 7/15 dias).
  - Mensagens fixadas e `@menções` internas + importação assistida da planilha atual do escritório.
  - Domínio próprio, headers de segurança (CSP, HSTS, `no-store`), Sentry, alertas de exfiltração e **teste real de backup + restore (Banco + Storage)**.
- **Definition of Done (DoD):** Checklist completo de prontidão de produção e LGPD aprovado; 100% dos casos ativos migrados; planilha antiga descontinuada.

### Fase 3 — Experiência Visual Estilo Monday.com & Campos Flexíveis *(Semanas 7 a 8)*
- **Objetivo:** Produtividade visual sobre o mesmo núcleo já validado.
- **Entregas:**
  - Visão **Kanban / Agrupamentos dinâmicos** (por fase, responsável ou urgência) consumindo o mesmo backend da tabela.
  - Campos personalizáveis por tipo de benefício em `JSONB` com schemas Zod versionados (`schema_version`).
  - Otimização de índices compostos/GIN validados com `EXPLAIN ANALYZE`.
- **Definition of Done (DoD):** Alternar Tabela ↔ Kanban sem alterar schema core; 100% dos campos `JSONB` validados por Zod; consultas de quadro < 100 ms em carga simulada.

### Fase 4 — Escala, Aceleradores Previdenciários e Migração R2 *(Sob Demanda)*
- **Objetivo:** Investir apenas onde houver retorno operacional real ou gatilho de custo.
- **Entregas orientadas a dados:**
  - **Unificador/Compressor de PDF para Meu INSS** (juntar fotos de WhatsApp em 1 PDF dentro do limite do INSS).
  - Geração automática de Kit Inicial (Procuração, Contrato, Hipossuficiência) e leitura assistida de Carta de Exigência/CNIS.
  - **Migração para Cloudflare R2** *somente* ao atingir ~70–80% da franquia do Supabase Pro, seguindo o runbook sem downtime com verificação 100% por `sha256_hash`.
