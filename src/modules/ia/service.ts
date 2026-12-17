import type { SupabaseClient } from "@supabase/supabase-js";
import { google } from "@ai-sdk/google";
import { generateText, Output } from "ai";
import { getAiEnv } from "@/infra/env";
import { createStorageService } from "@/infra/storage";
import { listChatByCasoRpc } from "@/modules/chat/repository";
import { findClienteAtivoById } from "@/modules/clientes/repository";
import {
  findDocumentoById,
  listDocumentosOperacionaisRpc,
} from "@/modules/documentos/repository";
import {
  normalizeCidCode,
  normalizeCidList,
  reconcileTitularidadeStatus,
  sanitizeTextForModel,
} from "@/modules/ia/sanitize";
import {
  analiseDocumentoOutputSchema,
  resumoHistoricoOutputSchema,
  type AnaliseDocumentoOutput,
  type ResumoHistoricoOutput,
} from "@/modules/ia/schemas";
import { recordDomainAudit, tryRecordDomainAudit } from "@/shared/audit";
import type { RequestMeta } from "@/shared/http";
import {
  getBeneficioLabel,
  getMesaLabel,
  getTagAtendimentoLabel,
  type BeneficioPrevidenciario,
  type MesaAtendimento,
  type TagAtendimento,
} from "@/shared/previdenciario";
import { checkRateLimit } from "@/shared/rate-limit";
import {
  AppServiceError,
  requireActiveColaborador,
} from "@/shared/service-error";

const MAX_DOCUMENT_ANALYSIS_BYTES = 15 * 1024 * 1024; // 15 MB
const SIGNED_AI_READ_TTL_SECONDS = 30;
const ALLOWED_ANALYSIS_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
]);

function calculateAgeFromIso(dateIso: string | null | undefined): number | null {
  if (!dateIso) return null;
  const parsed = new Date(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - parsed.getUTCFullYear();
  const m = now.getUTCMonth() - parsed.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < parsed.getUTCDate())) {
    age -= 1;
  }
  return age >= 0 && age <= 130 ? age : null;
}

function resolveAiModels(requestId: string) {
  const aiEnv = getAiEnv();
  if (!aiEnv.configured || aiEnv.modelIds.length === 0 || !aiEnv.provider) {
    const detail =
      aiEnv.reason === "MISSING_MODEL_ID"
        ? "Variavel AI_MODEL_ID nao encontrada neste ambiente (faca Redeploy apos adicionar)."
        : aiEnv.reason === "INVALID_MODEL_ID"
          ? "Formato invalido em AI_MODEL_ID."
          : "Credencial de IA ausente (defina GOOGLE_GENERATIVE_AI_API_KEY nas variaveis de ambiente).";
    throw new AppServiceError(503, "AI_UNCONFIGURED", detail, requestId);
  }
  return aiEnv.modelIds.map((id) => ({
    id,
    model: aiEnv.provider === "google" ? google(id) : id,
  }));
}

function classifyAiProviderError(
  error: unknown,
  fallbackLabel: string,
  requestId: string
): AppServiceError {
  const msg = error instanceof Error ? error.message : String(error);
  const lower = msg.toLowerCase();

  if (
    lower.includes("high demand") ||
    lower.includes("overloaded") ||
    lower.includes("503") ||
    lower.includes("unavailable")
  ) {
    return new AppServiceError(
      503,
      "AI_OVERLOADED",
      "O servidor de IA do Google esta com alta demanda neste instante. Aguarde alguns segundos e clique novamente.",
      requestId
    );
  }

  if (
    lower.includes("quota") ||
    lower.includes("rate limit") ||
    lower.includes("resource_exhausted") ||
    lower.includes("429")
  ) {
    return new AppServiceError(
      429,
      "AI_QUOTA_EXCEEDED",
      "Limite temporario de requisicoes da API de IA atingido. Aguarde 1 minuto e tente novamente.",
      requestId
    );
  }

  if (
    lower.includes("api key") ||
    lower.includes("unauthenticated") ||
    lower.includes("permission") ||
    lower.includes("401") ||
    lower.includes("403")
  ) {
    return new AppServiceError(
      502,
      "AI_AUTH_ERROR",
      "Chave GOOGLE_GENERATIVE_AI_API_KEY invalida ou sem permissao para este modelo.",
      requestId
    );
  }

  return new AppServiceError(
    502,
    "AI_EXECUTION_FAILED",
    `Nao foi possivel ${fallbackLabel} agora. Tente novamente em instantes.`,
    requestId
  );
}

async function runWithModelFallback<T>(
  models: Array<{ id: string; model: ReturnType<typeof google> | string }>,
  runner: (model: ReturnType<typeof google> | string) => Promise<T>,
  requestId: string,
  label: string
): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < models.length; i++) {
    const candidate = models[i];
    try {
      return await runner(candidate.model);
    } catch (error) {
      lastError = error;
      console.error(`[ia] tentativa falhou (${label}, modelo=${candidate.id})`, {
        request_id: requestId,
        attempt: i + 1,
        total_models: models.length,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  throw lastError;
}

export interface ResumoHistoricoResult {
  resumo: ResumoHistoricoOutput;
  gerado_em: string;
  contexto: {
    mensagens_lidas: number;
    visitas_lidas: number;
    documentos_listados: number;
  };
}

export async function resumirHistoricoCliente(
  supabase: SupabaseClient,
  clienteId: string,
  meta: RequestMeta
): Promise<ResumoHistoricoResult> {
  const actor = await requireActiveColaborador(supabase, meta);

  const rate = checkRateLimit(`ia_resumo:${actor.id}`, 12, 60_000);
  if (!rate.allowed) {
    throw new AppServiceError(
      429,
      "RATE_LIMITED",
      `Limite de resumos por minuto atingido. Aguarde ${rate.retryAfterSeconds}s.`,
      meta.requestId
    );
  }

  const models = resolveAiModels(meta.requestId);

  const { data: cliente, error: clienteError } = await findClienteAtivoById(
    supabase,
    clienteId
  );
  if (clienteError || !cliente) {
    throw new AppServiceError(
      404,
      "CLIENTE_NOT_FOUND",
      "Cliente nao encontrado.",
      meta.requestId
    );
  }

  const [chatRes, docsRes, visitasRes] = await Promise.all([
    listChatByCasoRpc(supabase, cliente.id, null, 30, 0),
    listDocumentosOperacionaisRpc(supabase, cliente.id, null, undefined, 30, 0),
    supabase
      .from("atendimentos_recepcao")
      .select(
        "mesa_destino, status, beneficio_foco, observacao_recepcao, resumo_atendimento, chegou_em, finalizou_atendimento_em"
      )
      .eq("cliente_id", cliente.id)
      .is("excluido_em", null)
      .order("chegou_em", { ascending: false })
      .limit(15),
  ]);

  const mensagens = chatRes.data ?? [];
  const documentos = docsRes.data ?? [];
  const visitas = visitasRes.data ?? [];

  const idade = calculateAgeFromIso(cliente.data_nascimento);
  const primeiroNome = cliente.nome_completo.trim().split(/\s+/)[0] ?? "Cliente";

  const beneficiosAvaliados = (cliente.beneficios_avaliados ?? []).map((b) =>
    getBeneficioLabel(b as BeneficioPrevidenciario)
  );
  const beneficioInteresse = cliente.beneficio_interesse
    ? getBeneficioLabel(cliente.beneficio_interesse)
    : "Nao definido";

  const linhasFicha = [
    `Nome (primeiro nome para saudacao): ${primeiroNome}`,
    `Idade aproximada: ${idade !== null ? `${idade} anos` : "Nao informada"}`,
    `Beneficio inicial: ${beneficioInteresse}`,
    `Beneficios avaliados: ${beneficiosAvaliados.length > 0 ? beneficiosAvaliados.join(", ") : "Nenhum avaliado"}`,
    `CID principal: ${cliente.cid_principal || "Nao informado"}`,
    `CIDs secundarios: ${(cliente.cids_secundarios ?? []).join(", ") || "Nenhum"}`,
    `Contrato assinado: ${cliente.contrato_assinado ? "Sim" : "Nao"}`,
    `Procuracao assinada: ${cliente.procuracao_assinada ? "Sim" : "Nao"}`,
    `CadUnico: ${cliente.cadunico_status ?? "nao_informado"}${cliente.cadunico_ultima_atualizacao ? ` (ultima atualizacao: ${cliente.cadunico_ultima_atualizacao})` : ""}`,
  ];

  if (cliente.observacoes_gerais) {
    linhasFicha.push(
      `Observacoes gerais: ${sanitizeTextForModel(cliente.observacoes_gerais, 800)}`
    );
  }

  const linhasMsgs = mensagens.slice(0, 30).map((m) => {
    const data = new Date(m.criado_em).toLocaleDateString("pt-BR");
    const tag = getTagAtendimentoLabel(m.tag_atendimento as TagAtendimento);
    const texto = sanitizeTextForModel(m.mensagem, 500);
    return `- [${data}] (${tag}) ${texto}`;
  });

  const linhasVisitas = visitas.map((v) => {
    const data = new Date(v.chegou_em as string).toLocaleDateString("pt-BR");
    const mesa = getMesaLabel(v.mesa_destino as MesaAtendimento);
    const resumo = sanitizeTextForModel(
      (v.resumo_atendimento as string | null) ??
        (v.observacao_recepcao as string | null),
      350
    );
    return `- [${data}] Mesa: ${mesa} | Status: ${v.status}${resumo ? ` | Notas: ${resumo}` : ""}`;
  });

  const linhasDocs = documentos.slice(0, 30).map((d) => {
    const data = new Date(d.criado_em).toLocaleDateString("pt-BR");
    return `- [${data}] ${d.nome_original} (${d.categoria_documento})`;
  });

  const prompt = [
    "=== FICHA RESUMIDA DO CLIENTE (SEM CPF E SEM CREDENCIAIS) ===",
    ...linhasFicha,
    "",
    `=== ATUALIZACOES RECENTES (${linhasMsgs.length}) ===`,
    ...(linhasMsgs.length > 0 ? linhasMsgs : ["Nenhuma atualizacao registrada."]),
    "",
    `=== VISITAS E ATENDIMENTOS (${linhasVisitas.length}) ===`,
    ...(linhasVisitas.length > 0 ? linhasVisitas : ["Nenhuma visita registrada."]),
    "",
    `=== ARQUIVOS ANEXADOS NA PASTA (${linhasDocs.length}) ===`,
    ...(linhasDocs.length > 0 ? linhasDocs : ["Nenhum arquivo anexado."]),
  ].join("\n");

  const system = [
    "Voce e um assistente operacional de um escritorio previdenciario brasileiro.",
    "Sua tarefa e resumir de forma objetiva, clara e fiel apenas os fatos presentes no historico fornecido.",
    "Regras obrigatorias:",
    "1. Responda sempre em portugues do Brasil com acentuacao correta.",
    "2. Nunca invente datas, CIDs, documentos ou fatos que nao estejam nos dados.",
    "3. Nunca use a palavra 'dossie'; prefira 'registros', 'historico' ou 'pasta do cliente'.",
    "4. Na mensagem de WhatsApp sugerida, seja cordial, objetivo, use apenas o primeiro nome do cliente e nunca inclua observacoes internas ou dados sensiveis.",
  ].join("\n");

  try {
    const result = await runWithModelFallback(
      models,
      (model) =>
        generateText({
          model,
          output: Output.object({
            schema: resumoHistoricoOutputSchema,
          }),
          system,
          prompt,
          maxRetries: 1,
        }),
      meta.requestId,
      "resumo"
    );

    await recordDomainAudit(supabase, {
      acao: "ia_resumir_historico_cliente",
      entidade: "clientes",
      entidadeId: cliente.id,
      clienteId: cliente.id,
      sucesso: true,
      detalhes: {
        mensagens_lidas: linhasMsgs.length,
        visitas_lidas: linhasVisitas.length,
        documentos_listados: linhasDocs.length,
        tokens_entrada: result.usage?.inputTokens ?? null,
        tokens_saida: result.usage?.outputTokens ?? null,
      },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return {
      resumo: result.output,
      gerado_em: new Date().toISOString(),
      contexto: {
        mensagens_lidas: linhasMsgs.length,
        visitas_lidas: linhasVisitas.length,
        documentos_listados: linhasDocs.length,
      },
    };
  } catch (error) {
    if (error instanceof AppServiceError) throw error;
    await tryRecordDomainAudit(supabase, {
      acao: "ia_resumir_historico_cliente",
      entidade: "clientes",
      entidadeId: cliente.id,
      clienteId: cliente.id,
      sucesso: false,
      detalhes: {
        motivo: "falha_provedor_ia",
      },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    throw classifyAiProviderError(error, "gerar o resumo", meta.requestId);
  }
}

export interface AnaliseDocumentoResult {
  analise: AnaliseDocumentoOutput;
  documento: {
    id: string;
    nome_original: string;
    cliente_id: string;
  };
  analisado_em: string;
}

export async function analisarDocumentoCliente(
  supabase: SupabaseClient,
  documentoId: string,
  meta: RequestMeta
): Promise<AnaliseDocumentoResult> {
  const actor = await requireActiveColaborador(supabase, meta);

  const rate = checkRateLimit(`ia_documento:${actor.id}`, 10, 60_000);
  if (!rate.allowed) {
    throw new AppServiceError(
      429,
      "RATE_LIMITED",
      `Limite de analises de documentos por minuto atingido. Aguarde ${rate.retryAfterSeconds}s.`,
      meta.requestId
    );
  }

  const models = resolveAiModels(meta.requestId);

  const { data: doc, error: docError } = await findDocumentoById(
    supabase,
    documentoId
  );
  if (docError || !doc) {
    throw new AppServiceError(
      404,
      "DOCUMENTO_NOT_FOUND",
      "Documento nao encontrado ou excluido.",
      meta.requestId
    );
  }

  if (doc.status_upload !== "disponivel") {
    throw new AppServiceError(
      409,
      "DOCUMENTO_UNAVAILABLE",
      "Documento ainda nao disponivel para analise.",
      meta.requestId
    );
  }

  if (!ALLOWED_ANALYSIS_MIMES.has(doc.mime_type)) {
    throw new AppServiceError(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "A analise por IA suporta apenas arquivos PDF, JPG ou PNG.",
      meta.requestId
    );
  }

  if (doc.tamanho_bytes > MAX_DOCUMENT_ANALYSIS_BYTES) {
    throw new AppServiceError(
      413,
      "DOCUMENTO_TOO_LARGE",
      "Arquivo acima de 15 MB nao pode ser analisado diretamente pela IA.",
      meta.requestId
    );
  }

  const { data: cliente } = await findClienteAtivoById(
    supabase,
    doc.cliente_id
  );
  if (!cliente) {
    throw new AppServiceError(
      404,
      "CLIENTE_NOT_FOUND",
      "Cliente associado ao documento nao encontrado.",
      meta.requestId
    );
  }

  const storage = createStorageService(supabase, doc.provedor);
  let signedUrl: string;
  try {
    signedUrl = await storage.createSignedReadUrl({
      bucket: doc.bucket_nome,
      key: doc.chave_arquivo,
      expiresInSeconds: SIGNED_AI_READ_TTL_SECONDS,
    });
  } catch {
    throw new AppServiceError(
      502,
      "STORAGE_READ_FAILED",
      "Nao foi possivel obter acesso temporario ao arquivo no storage.",
      meta.requestId
    );
  }

  const fileResponse = await fetch(signedUrl);
  if (!fileResponse.ok) {
    throw new AppServiceError(
      502,
      "STORAGE_DOWNLOAD_FAILED",
      "Falha ao ler o conteudo do arquivo para analise.",
      meta.requestId
    );
  }

  const fileBytes = new Uint8Array(await fileResponse.arrayBuffer());

  const nascFormatada = cliente.data_nascimento
    ? cliente.data_nascimento.split("-").reverse().join("/")
    : "Nao informada";

  const system = [
    "Voce e um analista documental e auditor de conformidade especializado em previdencia social brasileira (INSS).",
    "Sua PRIMEIRA obrigacao e conferir se o documento anexado (laudo medico, exame, atestado, contrato, procuracao, documento de identidade, comprovante ou carta do INSS) realmente pertence ao titular da pasta informado.",
    "Regras obrigatorias:",
    "1. Responda em portugues do Brasil com acentuacao correta.",
    "2. Conferencia de titularidade (CRITICO): compare o nome do paciente/titular/outorgante escrito no documento com o titular da pasta. Se o documento estiver em nome de OUTRA pessoa, marque titularidade_status como 'divergente', informe o nome encontrado em titular_identificado e inclua um alerta claro em pendencias_identificadas.",
    "3. Extraia codigos CID-10 exatamente como escritos (ex: M54.5, F32.2, I10). Se nao houver CID legivel, retorne null.",
    "4. Nunca inclua numero de CPF completo, RG ou senhas no resumo tecnico.",
    "5. Sinalize em pendencias_identificadas se faltar data, assinatura/CRM do medico, assinatura do cliente (em contratos/procuracoes), se o documento estiver ilegivel ou se nao descrever limitacao/incapacidade.",
    "6. Nunca use a palavra 'dossie'.",
  ].join("\n");

  try {
    const result = await runWithModelFallback(
      models,
      (model) =>
        generateText({
          model,
          output: Output.object({
            schema: analiseDocumentoOutputSchema,
          }),
          system,
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: [
                    `Titular da pasta (cliente esperado): ${cliente.nome_completo}`,
                    `Data de nascimento do cliente: ${nascFormatada}`,
                    `CPF mascarado do cliente (para conferencia parcial): ${cliente.cpf_mascarado}`,
                    `Nome do arquivo anexado: ${doc.nome_original}`,
                    "",
                    "Verifique primeiro se o documento pertence de fato ao titular da pasta acima. Em seguida, extraia tipo, data, CIDs, resumo tecnico e pendencias.",
                  ].join("\n"),
                },
                {
                  type: "file",
                  data: fileBytes,
                  mediaType: doc.mime_type,
                },
              ],
            },
          ],
          maxRetries: 1,
        }),
      meta.requestId,
      "documento"
    );

    const cidPrincipal = normalizeCidCode(result.output.cid_principal);
    const cidsSecundarios = normalizeCidList(
      result.output.cids_secundarios ?? [],
      cidPrincipal
    );

    const titularIdentificado = result.output.titular_identificado
      ? sanitizeTextForModel(result.output.titular_identificado, 160)
      : null;

    const titularidadeStatus = reconcileTitularidadeStatus({
      clienteNome: cliente.nome_completo,
      titularIdentificado,
      modelStatus: result.output.titularidade_status,
    });

    const pendenciasBase = (result.output.pendencias_identificadas ?? [])
      .map((p) => sanitizeTextForModel(p, 300))
      .filter(Boolean);

    if (
      titularidadeStatus === "divergente" &&
      !pendenciasBase.some((p) => /titular|outra pessoa|diverg/i.test(p))
    ) {
      pendenciasBase.unshift(
        `Titularidade divergente: documento em nome de ${titularIdentificado ?? "outra pessoa"}, diferente de ${cliente.nome_completo}.`
      );
    }

    const titularidadeJustificativa =
      titularidadeStatus === "divergente" &&
      result.output.titularidade_status !== "divergente"
        ? `O nome identificado no documento (${titularIdentificado ?? "outro titular"}) diverge do titular desta pasta (${cliente.nome_completo}).`
        : sanitizeTextForModel(result.output.titularidade_justificativa, 300);

    const normalized: AnaliseDocumentoOutput = {
      ...result.output,
      titular_identificado: titularIdentificado,
      titularidade_status: titularidadeStatus,
      titularidade_justificativa: titularidadeJustificativa,
      cid_principal: cidPrincipal,
      cids_secundarios: cidsSecundarios,
      resumo_tecnico: sanitizeTextForModel(result.output.resumo_tecnico, 1500),
      pendencias_identificadas: pendenciasBase,
    };

    await recordDomainAudit(supabase, {
      acao: "ia_analisar_documento_cliente",
      entidade: "anexos_documentos",
      entidadeId: doc.id,
      clienteId: doc.cliente_id,
      casoId: doc.caso_id,
      sucesso: true,
      detalhes: {
        mime_type: doc.mime_type,
        tamanho_bytes: doc.tamanho_bytes,
        tipo_documento: normalized.tipo_documento,
        titularidade_status: normalized.titularidade_status,
        cid_principal: normalized.cid_principal,
        total_cids_secundarios: normalized.cids_secundarios.length,
        tokens_entrada: result.usage?.inputTokens ?? null,
        tokens_saida: result.usage?.outputTokens ?? null,
      },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return {
      analise: normalized,
      documento: {
        id: doc.id,
        nome_original: doc.nome_original,
        cliente_id: doc.cliente_id,
      },
      analisado_em: new Date().toISOString(),
    };
  } catch (error) {
    if (error instanceof AppServiceError) throw error;
    await tryRecordDomainAudit(supabase, {
      acao: "ia_analisar_documento_cliente",
      entidade: "anexos_documentos",
      entidadeId: doc.id,
      clienteId: doc.cliente_id,
      casoId: doc.caso_id,
      sucesso: false,
      detalhes: {
        motivo: "falha_provedor_ia",
        mime_type: doc.mime_type,
      },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    throw classifyAiProviderError(error, "analisar este documento", meta.requestId);
  }
}
