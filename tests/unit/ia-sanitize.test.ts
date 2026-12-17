import { describe, expect, it } from "vitest";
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
  });
});
