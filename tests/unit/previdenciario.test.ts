import { describe, expect, it } from "vitest";
import {
  buildWhatsAppUrl,
  calculateAgeFromIsoDate,
  ETAPAS_DESFECHO,
  formatCpfInput,
  formatDurationMs,
  formatPhoneInput,
  getPrioridadeNivel,
  getPrioridadeSortRank,
  isCadUnicoDesatualizado,
  isValidCid10,
  normalizeUpperName,
  parseCidsList,
  suggestBeneficiosByBirthDate,
} from "@/shared/previdenciario";
import { createClienteSchema } from "@/modules/clientes/schemas";
import { finalizarAtendimentoSchema } from "@/modules/atendimentos/schemas";

describe("Helpers de dominio previdenciario", () => {
  it("normaliza nome para caixa alta removendo espacos extras", () => {
    expect(normalizeUpperName("  maria   aparecida da silva ")).toBe(
      "MARIA APARECIDA DA SILVA"
    );
  });

  it("aplica mascara de CPF limitando a 11 digitos e formata telefones", () => {
    expect(formatCpfInput("52998224725999")).toBe("529.982.247-25");
    expect(formatCpfInput("12345")).toBe("123.45");
    expect(formatPhoneInput("11988887777")).toBe("(11) 98888-7777");
    expect(formatPhoneInput("1133334444")).toBe("(11) 3333-4444");
  });

  it("valida e normaliza codigos CID-10", () => {
    expect(isValidCid10("m54.5")).toBe(true);
    expect(isValidCid10("I10")).toBe(true);
    expect(isValidCid10("F32.1")).toBe(true);
    expect(isValidCid10("123.4")).toBe(false);
    expect(isValidCid10("INVALIDO")).toBe(false);
    expect(parseCidsList("m54.5, i10; M54.5  f32.1")).toEqual([
      "M54.5",
      "I10",
      "F32.1",
    ]);
  });

  it("calcula idade e sugere BPC 88 para 65+ anos sem travar selecao", () => {
    expect(calculateAgeFromIsoDate("1958-04-10", "2026-12-11")).toBe(68);
    const res68 = suggestBeneficiosByBirthDate("1958-04-10", "2026-12-11");
    expect(res68.idade).toBe(68);
    expect(res68.sugestoes.some((s) => s.beneficio === "B88_bpc_idoso")).toBe(
      true
    );

    const res40 = suggestBeneficiosByBirthDate("1986-01-01", "2026-12-11");
    expect(res40.idade).toBe(40);
    expect(
      res40.sugestoes.some((s) => s.beneficio === "B87_bpc_deficiencia")
    ).toBe(true);
    expect(res40.sugestoes.some((s) => s.beneficio === "B88_bpc_idoso")).toBe(
      false
    );
  });

  it("identifica CadUnico desatualizado ha 24+ meses", () => {
    expect(isCadUnicoDesatualizado("possui", "2024-01-01", "2026-12-11")).toBe(
      true
    );
    expect(isCadUnicoDesatualizado("possui", "2026-01-01", "2026-12-11")).toBe(
      false
    );
    expect(
      isCadUnicoDesatualizado("nao_possui", "2020-01-01", "2026-12-11")
    ).toBe(false);
  });

  it("formata duracao de cronometro em MM:SS e HH:MM:SS", () => {
    expect(formatDurationMs(65_000)).toBe("01:05");
    expect(formatDurationMs(3_661_000)).toBe("01:01:01");
    expect(formatDurationMs(-5000)).toBe("00:00");
  });

  it("ordena prioridades corretamente (urgente -> preferencial -> normal) e monta URL WhatsApp", () => {
    expect(getPrioridadeNivel(["pagamento_banco"])).toBe("urgente");
    expect(getPrioridadeNivel(["preferencial_60_mais"])).toBe("preferencial");
    expect(getPrioridadeNivel(["acompanhamento_prioritario"])).toBe(
      "preferencial"
    );
    expect(getPrioridadeNivel([])).toBe("normal");
    expect(getPrioridadeSortRank(["fragilidade_saude"])).toBeLessThan(
      getPrioridadeSortRank(["preferencial_60_mais"])
    );
    expect(getPrioridadeSortRank(["preferencial_60_mais"])).toBeLessThan(
      getPrioridadeSortRank([])
    );

    expect(buildWhatsAppUrl("(92) 99999-8888")).toBe(
      "https://wa.me/5592999998888"
    );
    expect(buildWhatsAppUrl("12345")).toBeNull();
    expect(ETAPAS_DESFECHO).toHaveLength(7);
  });

  it("valida Representante Legal com CPF e etapa de desfecho", () => {
    const valid = createClienteSchema.safeParse({
      nome_completo: "Lucas da Silva",
      cpf: "52998224725",
      possui_representante: true,
      representante_tipo: "representante_legal",
      representante_nome: "Maria da Silva",
      representante_vinculo: "Mae",
      representante_cpf: "11144477735",
      govbr_situacao: "precisa_recuperar",
      sem_indicador: true,
    });
    expect(valid.success).toBe(true);

    const missingRepName = createClienteSchema.safeParse({
      nome_completo: "Lucas da Silva",
      cpf: "52998224725",
      possui_representante: true,
      representante_tipo: "curador",
    });
    expect(missingRepName.success).toBe(false);

    const finishValid = finalizarAtendimentoSchema.safeParse({
      etapa_desfecho: "pendente_documentacao",
      govbr_situacao: "precisa_recuperar",
      govbr_observacao: "SMS vai para a filha",
    });
    expect(finishValid.success).toBe(true);
  });
});
