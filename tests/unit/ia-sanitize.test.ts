import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  maskCpfInText,
  maskPossibleSecrets,
  normalizeCidCode,
  normalizeCidList,
  reconcileTitularidadeStatus,
  sanitizeTextForModel,
} from "@/modules/ia/sanitize";
import {
  analiseDocumentoOutputSchema,
  resumoHistoricoOutputSchema,
} from "@/modules/ia/schemas";
import { auditarPastaPorBeneficio } from "@/modules/ia/beneficios-checklist";
import { splitPdfBySegments } from "@/modules/ia/pdf-split";

describe("IA LGPD sanitizer", () => {
  it("mascara CPF formatado e somente digitos em textos livres", () => {
    const input = "Cliente CPF 123.456.789-01 trouxe doc do conjuge 98765432100.";
    const masked = maskCpfInText(input);
    expect(masked).not.toContain("123.456.789-01");
    expect(masked).not.toContain("98765432100");
    expect(masked).toContain("[CPF_OCULTADO]");
  });

  it("mascara senhas Gov.br eventualmente digitadas em observacoes", () => {
    const input = "Cliente passou senha gov.br: Brasil@2026 e pediu retorno.";
    const masked = maskPossibleSecrets(input);
    expect(masked).not.toContain("Brasil@2026");
    expect(masked).toContain("[OCULTADA]");
  });

  it("sanitiza e trunca textos muito longos", () => {
    const raw = `CPF 111.222.333-44 ${"A".repeat(200)}`;
    const out = sanitizeTextForModel(raw, 40);
    expect(out).not.toContain("111.222.333-44");
    expect(out.length).toBeLessThanOrEqual(43);
    expect(out.endsWith("...")).toBe(true);
  });

  it("normaliza e deduplica codigos CID-10 validos", () => {
    expect(normalizeCidCode("cid m54.5")).toBe("M54.5");
    expect(normalizeCidCode("F32.2")).toBe("F32.2");
    expect(normalizeCidCode("invalido")).toBeNull();

    const list = normalizeCidList(["m54.5", "F32.2", "I10", "f32.2", "abc"], "M54.5");
    expect(list).toEqual(["F32.2", "I10"]);
  });

  it("valida schemas estruturados de resumo e analise de documento", () => {
    const resumo = resumoHistoricoOutputSchema.parse({
      visao_geral: "Cliente em atendimento para avaliacao de beneficio por incapacidade.",
      pontos_concluidos: ["Contrato assinado"],
      pendencias: ["Trazer laudo atualizado"],
      proximo_passo_sugerido: "Solicitar laudo com CID e CRM.",
      mensagem_whatsapp_sugerida: "Ola Maria, tudo bem? Poderia nos enviar o laudo atualizado?",
    });
    expect(resumo.pontos_concluidos).toHaveLength(1);

    const analise = analiseDocumentoOutputSchema.parse({
      titular_identificado: "MARIA JESUILA PEREIRA DE LIRA",
      titularidade_status: "compativel",
      titularidade_justificativa: "Nome no documento coincide com a titular.",
      categoria_checklist: "documento_medico",
      categorias_adicionais: [],
      tipo_documento: "Laudo Medico",
      data_documento: "10/11/2026",
      cid_principal: "M54.5",
      cids_secundarios: ["G55.1"],
      resumo_tecnico: "Laudo ortopedico descrevendo lombalgia cronica.",
      pendencias_identificadas: [],
      beneficio_sugerido: "Auxilio-Doenca",
    });
    expect(analise.cid_principal).toBe("M54.5");
  });

  it("audita pasta BPC 87 detectando RG nao assina (a rogo), CadUnico desatualizado e titular divergente", () => {
    const auditoria = auditarPastaPorBeneficio({
      clienteNome: "MARIA JESUILA PEREIRA DE LIRA",
      beneficio: "bpc_87",
      now: new Date("2026-12-17T12:00:00Z"),
      documentos: [
        {
          id: "doc-rg",
          nome_original: "rg_maria.pdf",
          analise: analiseDocumentoOutputSchema.parse({
            titular_identificado: "MARIA JESUILA PEREIRA DE LIRA",
            titularidade_status: "compativel",
            titularidade_justificativa: "Titular confirmado.",
            categoria_checklist: "rg",
            categorias_adicionais: [],
            tipo_documento: "RG",
            data_documento: "10/05/2010",
            cid_principal: null,
            cids_secundarios: [],
            resumo_tecnico: "RG modelo antigo sem assinatura do titular.",
            pendencias_identificadas: [],
            beneficio_sugerido: null,
            rg_detalhes: {
              formato: "rg_antigo",
              data_expedicao: "10/05/2010",
              cliente_assina: "nao_assina",
              possui_cpf_no_documento: true,
            },
          }),
        },
        {
          id: "doc-cad",
          nome_original: "cadunico.pdf",
          analise: analiseDocumentoOutputSchema.parse({
            titular_identificado: "MARIA JESUILA PEREIRA DE LIRA",
            titularidade_status: "compativel",
            titularidade_justificativa: "Titular confirmado.",
            categoria_checklist: "cadunico",
            categorias_adicionais: [],
            tipo_documento: "CadUnico",
            data_documento: "01/01/2023",
            cid_principal: null,
            cids_secundarios: [],
            resumo_tecnico: "Folha resumo do CadUnico.",
            pendencias_identificadas: [],
            beneficio_sugerido: "BPC 87",
            cadunico_detalhes: {
              data_ultima_atualizacao: "01/01/2023",
              qtd_pessoas_grupo_familiar: 3,
              renda_per_capita_texto: "R$ 300,00",
              endereco_resumido: "Rua A, 123",
            },
          }),
        },
        {
          id: "doc-terceiro",
          nome_original: "PAULO_SERGIO.pdf",
          analise: analiseDocumentoOutputSchema.parse({
            titular_identificado: "PAULO SERGIO",
            titularidade_status: "divergente",
            titularidade_justificativa: "Pertence a Paulo Sergio.",
            categoria_checklist: "documento_medico",
            categorias_adicionais: [],
            tipo_documento: "Exame",
            data_documento: "05/06/2024",
            cid_principal: null,
            cids_secundarios: [],
            resumo_tecnico: "Exame de terceiro.",
            pendencias_identificadas: [],
            beneficio_sugerido: null,
          }),
        },
      ],
    });

    expect(auditoria.zipFilename).toBe("MARIA_JESUILA_PEREIRA_DE_LIRA_BPC87.zip");
    expect(auditoria.total_divergentes).toBe(1);
    expect(auditoria.alertas.some((a) => /a rogo/i.test(a.titulo))).toBe(true);
    expect(auditoria.alertas.some((a) => /CadÚnico desatualizado/i.test(a.titulo))).toBe(true);
    expect(auditoria.alertas.some((a) => /RG antigo/i.test(a.titulo))).toBe(true);
    expect(auditoria.alertas.some((a) => /3 pessoas no grupo familiar/i.test(a.titulo))).toBe(true);
  });

  it("forca titularidade divergente quando o documento pertence a outra pessoa", () => {
    expect(
      reconcileTitularidadeStatus({
        clienteNome: "MARIA JESUILA PEREIRA DE LIRA",
        titularIdentificado: "PAULO SERGIO DA SILVA",
        modelStatus: "compativel",
      })
    ).toBe("divergente");

    expect(
      reconcileTitularidadeStatus({
        clienteNome: "MARIA JESUILA PEREIRA DE LIRA",
        titularIdentificado: "Maria Jesuíla Pereira de Lira",
        modelStatus: "compativel",
      })
    ).toBe("compativel");

    expect(
      reconcileTitularidadeStatus({
        clienteNome: "MARIA JESUILA PEREIRA DE LIRA",
        titularIdentificado: null,
        modelStatus: "compativel",
      })
    ).toBe("nao_identificado");

    // Documento de familiar/representante (mae/pai/acompanhante) e complemento legitimo, nao divergente
    expect(
      reconcileTitularidadeStatus({
        clienteNome: "BRUNA CAETANO DE ALMEIDA",
        titularIdentificado: "ANA CAETANO DE ALMEIDA",
        modelStatus: "compativel",
        categoriaChecklist: "rg",
      })
    ).toBe("familiar_ou_representante");
  });

  it("nao dispara alerta de RG antigo para CIN/RG novo com QR Code e separa PDF multipagina corretamente", async () => {
    const auditoria = auditarPastaPorBeneficio({
      clienteNome: "BRUNA CAETANO DE ALMEIDA",
      beneficio: "bpc_87",
      now: new Date("2026-12-17T12:00:00Z"),
      documentos: [
        {
          id: "doc-cin",
          nome_original: "DOC_BRUNA.pdf",
          analise: analiseDocumentoOutputSchema.parse({
            titular_identificado: "BRUNA CAETANO DE ALMEIDA",
            titularidade_status: "compativel",
            titularidade_justificativa: "Titular confirmado.",
            categoria_checklist: "rg",
            categorias_adicionais: ["documento_medico"],
            segmentos_paginas: [
              { categoria: "rg", pagina_inicio: 1, pagina_fim: 1 },
              { categoria: "documento_medico", pagina_inicio: 2, pagina_fim: 3 },
            ],
            tipo_documento: "CIN",
            data_documento: "10/03/2024",
            cid_principal: "F84.0",
            cids_secundarios: [],
            resumo_tecnico: "CIN nova + laudo medico.",
            pendencias_identificadas: [],
            beneficio_sugerido: "BPC 87",
            rg_detalhes: {
              formato: "cin_novo",
              data_expedicao: "10/03/2024",
              cliente_assina: "assina",
              possui_cpf_no_documento: true,
              possui_qr_code_ou_mrz: true,
            },
          }),
        },
      ],
    });

    expect(auditoria.alertas.some((a) => /RG antigo/i.test(a.titulo))).toBe(false);

    // Cria PDF sintetico de 3 paginas e valida separacao real via pdf-lib
    const src = await PDFDocument.create();
    src.addPage();
    src.addPage();
    src.addPage();
    const srcBytes = new Uint8Array(await src.save());

    const parts = await splitPdfBySegments(srcBytes, [
      { categoria: "rg", pagina_inicio: 1, pagina_fim: 1 },
      { categoria: "documento_medico", pagina_inicio: 2, pagina_fim: 3 },
    ]);

    expect(parts).not.toBeNull();
    expect(parts).toHaveLength(2);
    expect(parts?.[0]?.categoria).toBe("rg");
    expect(parts?.[0]?.pages).toEqual([1]);
    expect(parts?.[1]?.categoria).toBe("documento_medico");
    expect(parts?.[1]?.pages).toEqual([2, 3]);
  });
});
