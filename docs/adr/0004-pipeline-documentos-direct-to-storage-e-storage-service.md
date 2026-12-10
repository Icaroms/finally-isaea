# ADR-0004: Pipeline Seguro de Documentos, Direct-to-Storage e `StorageService`

- **Status:** Aceito
- **Data:** 2026-12-10
- **Fase:** Fase 0 — Fundação

## Contexto

O acervo documental do escritório inclui CNIS, processos administrativos completos do INSS (com dezenas de megabytes), cartas de exigência, procurações e laudos médicos — além de fotos de celular (JPG/PNG) recebidas via WhatsApp. Três riscos críticos precisam ser tratados desde o desenho inicial:
1. Trafegar arquivos de 15–50 MB através de rotas serverless do BFF estoura limites de payload e memória.
2. Exibir PDFs em modal fullscreen bloqueante impede o colaborador de ler um CNIS ou carta de exigência enquanto preenche dados no caso, levando ao download local no computador e enfraquecendo a proteção LGPD.
3. Acoplar telas diretamente ao SDK do Supabase Storage cria *vendor lock-in* quando o volume de egress justificar migração para Cloudflare R2.

## Decisão

1. **Abstração Agnóstica (`StorageService`):**
   - Nenhum módulo de negócio ou UI acessa diretamente SDKs de Storage. Toda operação passa por `StorageService` (`src/infra/storage/storage.interface.ts`), orientado pelas colunas `provedor`, `bucket_nome` e `chave_arquivo` na tabela `anexos_documentos`.
   - Uso preferencial de interface compatível com protocolo **S3** desde a Fase 1 (Supabase Storage privado), permitindo adicionar o adapter `cloudflare_r2` na Fase 4 com dual-read e backfill verificado por `sha256_hash` sem reescrever regras de negócio.
2. **Privacidade e Nomenclatura Anônima:**
   - Buckets 100% privados, sem URL pública permanente.
   - Chaves de objeto estritamente anônimas: `clientes/<cliente_id>/<uuid>.<ext>`. Nunca incluir nome, CPF ou número de benefício na chave ou na URL assinada.
3. **Upload Direct-to-Storage em 2 Etapas e Whitelist Real:**
   - Formatos aceitos inicialmente: `application/pdf`, `image/jpeg` e `image/png`.
   - **Etapa 1 (`upload-init`):** BFF valida sessão, RBAC, acesso ao cliente/caso e limite máximo de tamanho por arquivo, grava registro em `anexos_documentos` com `status_upload = 'pendente'` e devolve uma Signed Upload URL (PUT) de curta duração vinculada ao `Content-Type`, limite de `Content-Length` e checksum assinado (`x-amz-checksum-sha256` quando suportado pelo provedor S3).
   - **Etapa 2 (`confirm`):** Browser envia o binário direto ao Object Storage e chama o BFF para confirmação. Sem baixar o arquivo inteiro para a memória do BFF, o servidor verifica existência e tamanho real no bucket via `HEAD`/metadados S3, inspeciona apenas os primeiros bytes (**magic bytes**) via Range request (`%PDF-`, JPEG `FF D8 FF`, PNG `89 50 4E 47`) e confirma a consistência do `sha256_hash` (via checksum nativo do provedor S3 ou worker assíncrono dedicado em arquivos grandes) antes de liberar `status_upload = 'disponivel'` e gravar `logs_auditoria`.
   - Como exceção controlada à regra geral de soft delete (ADR-0003), tarefa agendada periódica realiza expurgo físico apenas de registros `status_upload = 'pendente'` expirados (> 24h) e respectivos objetos órfãos no bucket.
4. **Visualização Segura em Split-View:**
   - Documentos abrem em **Split-View / drawer lateral** ao lado da timeline, prazos e checklist do caso.
   - Acesso emitido via Signed GET curta (30–60s) diretamente para o Object Storage configurado com política explícita de CORS e exposição de cabeçalhos `Range`, `Accept-Ranges` e `Content-Range`, com `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` e renderização isolada em canvas via `pdf.js` (neutralizando scripts embutidos em PDFs e evitando trafegar arquivos grandes pelo BFF).
   - Para leituras longas (ex.: CNIS/PA extenso), a sessão de leitura renova a Signed URL curta de forma transparente enquanto o colaborador permanecer `'ativo'`.
   - Rate limiting por colaborador na emissão de visualizações/downloads e registro obrigatório de **toda** abertura/download em `logs_auditoria`.

## Alternativas Descartadas

1. **Upload passando binário pelo BFF/Server Actions:** Falha para arquivos grandes (> 4,5 MB em ambientes serverless padrão) e consome memória/largura de banda do servidor de aplicação.
2. **Restringir upload exclusivamente a PDF e usar modal bloqueante com URL de 180s:** Aumenta atrito operacional (fotos de celular chegam em JPG/PNG), força downloads locais e permite compartilhamento temporário de URL sem revogação.

## Consequências e Critério de Revisão

- **Positivas:** Suporta arquivos grandes sem gargalo no BFF, evita download local desnecessário, valida arquivos reais por *magic bytes* e garante portabilidade para Cloudflare R2.
- **Trade-offs:** Exige fluxo explícito de 2 etapas (`init` + `confirm`) e limpeza periódica de uploads abandonados.
- **Critério de Revisão:** Disparar implementação do adapter Cloudflare R2 apenas quando o consumo real atingir ~70–80% da franquia de storage/egress do plano inicial.
