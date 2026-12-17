import { z } from "zod";

export const resumoHistoricoOutputSchema = z.object({
  visao_geral: z
    .string()
    .describe(
      "Resumo objetivo em 2 a 3 frases sobre quem e o cliente, beneficio em foco e situacao atual."
    ),
  pontos_concluidos: z
    .array(z.string())
    .max(6)
    .describe(
      "Lista curta do que ja foi realizado (visitas, documentos entregues, assinaturas)."
    ),
  pendencias: z
    .array(z.string())
    .max(6)
    .describe(
      "Lista curta do que falta resolver (documentos, CadUnico desatualizado, contrato/procuracao, avaliacao de beneficio)."
    ),
  proximo_passo_sugerido: z
    .string()
    .describe(
      "Uma acao pratica recomendada para o consultor no proximo contato."
    ),
  mensagem_whatsapp_sugerida: z
    .string()
    .describe(
      "Mensagem educada e curta em portugues do Brasil pronta para enviar ao cliente no WhatsApp, sem expor dados sensiveis ou notas internas."
    ),
});

export type ResumoHistoricoOutput = z.infer<typeof resumoHistoricoOutputSchema>;

export const analiseDocumentoOutputSchema = z.object({
  titular_identificado: z
    .string()
    .nullable()
    .describe(
      "Nome completo da pessoa/paciente/outorgante que aparece escrito dentro do documento (ou null se nao houver nome legivel)."
    ),
  titularidade_status: z
    .enum(["compativel", "divergente", "nao_identificado"])
    .describe(
      "compativel se o documento pertence ao titular da pasta (tolerando pequenos erros de grafia ou abreviacao); divergente se pertence claramente a outra pessoa; nao_identificado se nao houver nome no documento."
    ),
  titularidade_justificativa: z
    .string()
    .describe(
      "Explicacao curta em 1 frase sobre a conferencia de titularidade entre o documento e o cliente da pasta."
    ),
  tipo_documento: z
    .string()
    .describe(
      "Classificacao curta do documento (ex: Laudo Medico, Atestado, Exame de Imagem, Receituario, Contrato, Procuracao, Documento de Identidade, Carta INSS, Comprovante, Outro)."
    ),
  data_documento: z
    .string()
    .nullable()
    .describe(
      "Data de emissao identificada no documento no formato DD/MM/AAAA, ou null se nao constar."
    ),
  cid_principal: z
    .string()
    .nullable()
    .describe(
      "Codigo CID-10 principal identificado (ex: M54.5, F32.2, I10), ou null se nao houver CID."
    ),
  cids_secundarios: z
    .array(z.string())
    .max(8)
    .describe(
      "Demais codigos CID-10 citados no documento (sem repetir o principal)."
    ),
  resumo_tecnico: z
    .string()
    .describe(
      "Resumo tecnico objetivo em 2 a 4 frases dos achados clinicos ou administrativos relevantes para analise previdenciaria."
    ),
  pendencias_identificadas: z
    .array(z.string())
    .max(6)
    .describe(
      "Eventuais falhas ou pontos de atencao no documento (ex: sem assinatura/CRM, sem data, laudo antigo, nao indica incapacidade laboral)."
    ),
  beneficio_sugerido: z
    .string()
    .nullable()
    .describe(
      "Sugestao meramente orientativa de beneficio compativel (ex: Auxilio-Doenca, BPC 87, Aposentadoria por Invalidez), ou null se nao aplicavel."
    ),
});

export type AnaliseDocumentoOutput = z.infer<
  typeof analiseDocumentoOutputSchema
>;
