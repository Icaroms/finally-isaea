import { z } from "zod";

export const DOCUMENTO_SLOT_KEYS = [
  "rg",
  "cpf",
  "comprovante_residencia",
  "procuracao",
  "contrato",
  "ctps",
  "certidao_civil",
  "cadunico",
  "grupo_familiar",
  "documento_medico",
  "gps",
  "dut",
  "cat",
  "ppp",
  "ltcat",
  "autodeclaracao_rural",
  "dap",
  "carteira_inscricao_rural",
  "documento_imovel_rural",
  "documento_locatario",
  "contribuicao_segurado_especial",
  "ctc",
  "cts",
  "rais",
  "extrato_analitico",
  "outro",
] as const;

export type DocumentoSlotKey = (typeof DOCUMENTO_SLOT_KEYS)[number];

export const documentoSlotKeySchema = z.enum(DOCUMENTO_SLOT_KEYS);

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
    .enum([
      "compativel",
      "familiar_ou_representante",
      "divergente",
      "nao_identificado",
    ])
    .describe(
      "compativel se o documento pertence ao titular da pasta; familiar_ou_representante se pertence a pai, mae, conjuge, filho(a), acompanhante ou representante legal do titular (complemento legitimo); divergente se pertence claramente a um terceiro sem vinculo (especialmente laudos/exames de outra pessoa); nao_identificado se nao houver nome legivel."
    ),
  vinculo_identificado: z
    .string()
    .nullable()
    .default(null)
    .describe(
      "Quando titularidade_status for familiar_ou_representante, informe o vinculo (ex: Mae, Pai, Representante Legal, Conjuge, Grupo Familiar). Caso contrario, null."
    ),
  titularidade_justificativa: z
    .string()
    .describe(
      "Explicacao curta em 1 frase sobre a conferencia de titularidade entre o documento e o cliente da pasta."
    ),
  categoria_checklist: documentoSlotKeySchema.describe(
    "Categoria principal do documento para o checklist de protocolo INSS."
  ),
  categorias_adicionais: z
    .array(documentoSlotKeySchema)
    .max(6)
    .default([])
    .describe(
      "Se o mesmo PDF/imagem contiver mais de um tipo de documento (ex: RG com numero do CPF junto, ou contrato e procuracao juntos), liste as categorias adicionais aqui."
    ),
  segmentos_paginas: z
    .array(
      z.object({
        categoria: documentoSlotKeySchema,
        pagina_inicio: z.number().int().min(1),
        pagina_fim: z.number().int().min(1),
        descricao_curta: z.string().nullable().default(null),
      })
    )
    .max(30)
    .default([])
    .describe(
      "Para arquivos PDF (especialmente com varias paginas misturando documentos), mapeie o intervalo de paginas (1-based, inclusivo) de cada tipo de documento encontrado na ordem em que aparece (ex: RG pag 1-1, Comprovante pag 2-2, Laudo pag 3-5). Se uma pagina tiver documento de pai/mae/representante, use categoria 'grupo_familiar'."
    ),
  tipo_documento: z
    .string()
    .describe(
      "Classificacao curta do documento (ex: Laudo Medico, Atestado, Exame de Imagem, RG, CIN, CPF, Comprovante de Residencia, Procuracao, Contrato, CadUnico, CTPS, GPS, Outro)."
    ),
  data_documento: z
    .string()
    .nullable()
    .describe(
      "Data de emissao ou atualizacao identificada no documento no formato DD/MM/AAAA, ou null se nao constar."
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
    .max(8)
    .describe(
      "Eventuais falhas ou pontos de atencao no documento (ex: sem assinatura/CRM, sem data, laudo antigo, nao indica incapacidade laboral, comprovante vencido)."
    ),
  beneficio_sugerido: z
    .string()
    .nullable()
    .describe(
      "Sugestao meramente orientativa de beneficio compativel (ex: Auxilio-Doenca, BPC 87, BPC 88, Aposentadoria), ou null se nao aplicavel."
    ),
  rg_detalhes: z
    .object({
      formato: z.enum(["cin_novo", "rg_antigo", "indeterminado"]),
      data_expedicao: z.string().nullable(),
      cliente_assina: z.enum(["assina", "nao_assina", "indeterminado"]),
      possui_cpf_no_documento: z.boolean(),
      possui_qr_code_ou_mrz: z.boolean().default(false),
    })
    .nullable()
    .default(null)
    .describe(
      "Preencha apenas se o documento for RG ou CIN. ATENCAO: marque 'cin_novo' se for a nova Carteira de Identidade Nacional (CIN, Decreto 10.977/2022 — diz 'CARTEIRA DE IDENTIDADE NACIONAL', usa CPF como numero unico, possui QR Code ou codigo MRZ 'IDBRA...' no rodape, ou versao digital Gov.br) OU RG estadual modelo novo (Decreto 9.278/2018, com QR Code no verso e expedido a partir de 2019). Marque 'rg_antigo' SOMENTE se for o RG classico tradicional antigo (papel verde tradicional SEM QR Code, SEM MRZ e SEM titulo 'Carteira de Identidade Nacional') OU expedido ha mais de 10 anos. Em cliente_assina, marque nao_assina se constar 'NAO ASSINA', 'ANALFABETO', 'IMPRESSAO DIGITAL' ou campo de assinatura vazio/traco."
    ),
  cadunico_detalhes: z
    .object({
      data_ultima_atualizacao: z.string().nullable(),
      qtd_pessoas_grupo_familiar: z.number().int().min(1).max(30).nullable(),
      renda_per_capita_texto: z.string().nullable(),
      endereco_resumido: z.string().nullable(),
    })
    .nullable()
    .default(null)
    .describe("Preencha apenas se o documento for Folha Resumo / Comprovante do CadUnico."),
  procuracao_contrato_detalhes: z
    .object({
      assinado: z.enum(["sim", "nao", "indeterminado"]),
      assinatura_a_rogo: z.boolean(),
      possui_duas_testemunhas: z.boolean(),
      datado: z.boolean(),
    })
    .nullable()
    .default(null)
    .describe(
      "Preencha apenas se o documento for Procuracao ou Contrato."
    ),
  comprovante_residencia_detalhes: z
    .object({
      em_nome_do_titular: z.enum(["sim", "nao", "indeterminado"]),
      data_emissao: z.string().nullable(),
      endereco_resumido: z.string().nullable(),
    })
    .nullable()
    .default(null)
    .describe("Preencha apenas se o documento for Comprovante de Residencia."),
});

export type AnaliseDocumentoOutput = z.infer<
  typeof analiseDocumentoOutputSchema
>;
