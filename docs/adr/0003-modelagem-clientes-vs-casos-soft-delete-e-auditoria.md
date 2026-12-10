# ADR-0003: Modelagem Clientes vs Casos, Soft Delete e Auditoria Imutável

- **Status:** Aceito
- **Data:** 2026-12-10
- **Fase:** Fase 0 — Fundação

## Contexto

A modelagem inicial consolidava dados pessoais do segurado e dados do pedido previdenciário em uma única tabela `clientes`, além de postergar a tabela `logs_auditoria` para a Fase 2. Na rotina real de um escritório previdenciário:
- Um único cliente (CPF) frequentemente possui múltiplos benefícios, requerimentos ou desdobramentos simultâneos e sucessivos (ex.: auxílio por incapacidade indeferido que segue para recurso no CRPS ou ação judicial enquanto corre planejamento de aposentadoria).
- Exigências do INSS (com prazo fatal de 30 dias) e datas de perícia não podem ficar enterradas em mensagens soltas de chat.
- Operar com dados de saúde e CPF em produção sem trilha de auditoria imutável compromete a conformidade LGPD (Art. 46) e exige refatoração em todos os endpoints posteriormente.

## Decisão

1. **Separação de Entidades (`clientes` 1:N `casos_previdenciarios`):**
   - `clientes`: entidade cadastral única por pessoa física (`cpf CHAR(11)` normalizado apenas com dígitos, validação via `CHECK (cpf ~ '^[0-9]{11}$')` e dígitos verificadores na aplicação).
   - `casos_previdenciarios`: vinculada `N:1` a `clientes`, concentrando `especie_beneficio`, `esfera` (`administrativo_inss`, `recursal_crps`, `judicial`), `numero_beneficio`, `protocolo_inss`, `numero_processo`, `der`, `status`, `responsavel_id` e `prazo_fatal`.
   - `prazos_eventos`: bloco estruturado separado para exigências do INSS, perícias médicas e audiências (data limite, responsável, status).
   - `atualizacoes_chat` e `anexos_documentos`: referenciam `cliente_id NOT NULL` e `caso_id NULLABLE` (permitindo documentos gerais do dossiê ou específicos de um caso).
2. **Unicidade com Soft Delete e Integridade Referencial:**
   - Proibido `ON DELETE CASCADE` físico em dados jurídicos; todas as chaves estrangeiras de negócio usam `ON DELETE RESTRICT`.
   - Unicidade de CPF garantida por índice parcial:
     `CREATE UNIQUE INDEX uq_clientes_cpf_ativo ON public.clientes (cpf) WHERE excluido_em IS NULL;`
   - Exclusões lógicas são executadas exclusivamente por **funções RPC transacionais** que validam papel autorizado, gravam `excluido_em`/`excluido_por` e inserem o evento correspondente em `logs_auditoria` na mesma transação — evitando conflito com políticas RLS de `SELECT` que filtram `excluido_em IS NULL`.
   - Alteração direta em `excluido_em` ou `excluido_por` via `UPDATE` comum é bloqueada por trigger/política fora da RPC controlada. Quando um cliente estiver com `excluido_em IS NOT NULL`, as políticas RLS de `casos_previdenciarios`, `prazos_eventos`, `atualizacoes_chat` e `anexos_documentos` ocultam automaticamente os registros filhos da operação comum.
3. **Auditoria Imutável (`logs_auditoria`) desde a Fase 1:**
   - Tabela *append-only* protegida em múltiplas camadas no banco: `REVOKE UPDATE, DELETE, TRUNCATE` para roles de aplicação + trigger `BEFORE UPDATE OR DELETE OR TRUNCATE` lançando exceção incondicional.
   - Inserções de aplicação ocorrem via função RPC controlada (`public.registrar_auditoria`), que deriva `colaborador_id`, `papel_no_momento` e `criado_em` no servidor, impedindo falsificação de identidade ou carimbo temporal.
   - Registra `colaborador_id`, `papel_no_momento`, `acao`, `entidade`, `entidade_id`, `cliente_id`, `caso_id`, `sucesso` (incluindo tentativas negadas `403`), `detalhes`, `endereco_ip`, `user_agent` e `request_id`.
   - Retenção e LGPD: registros de auditoria são mantidos sob base legal de cumprimento de obrigação regulatória e exercício regular de direitos (Art. 7º, II e VI da LGPD), com rotina futura de anonimização de `endereco_ip` e `user_agent` após o prazo prescricional aplicável.
4. **Governança de Colunas `JSONB`:**
   - Colunas flexíveis (`detalhes` de auditoria e atributos extras por benefício) exigem `schema_version` inteiro positivo imposto por `CHECK` constraint no PostgreSQL e validação estrita com **Zod** antes de persistir ou ler.

## Alternativas Descartadas

1. **Manter relação 1:1 em `clientes` no MVP e separar depois:** Geraria duplicação de CPF ou sobrescrita de histórico e exigiria migração destrutiva de documentos e mensagens já vinculados apenas a `cliente_id`.
2. **Adiar `logs_auditoria` para a Fase 2:** Exporia o piloto com dados reais sem rastreabilidade de visualização de laudos e downloads.

## Consequências e Critério de Revisão

- **Positivas:** Modelo aderente ao domínio previdenciário desde a primeira migration, rastreabilidade jurídica completa e evolução segura de quadros/filtros sem quebrar o núcleo relacional.
- **Trade-offs:** Exige que todo fluxo de exclusão lógica passe por RPC controlada e todo payload `JSONB` tenha schema Zod versionado.
- **Critério de Revisão:** Avaliar particionamento mensal ou arquivamento de `logs_auditoria` quando a tabela ultrapassar centenas de milhares de registros ou impactar tempo de backup.
