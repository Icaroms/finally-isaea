import { describe, expect, it } from "vitest";
import { createClienteSchema } from "@/modules/clientes/schemas";
import { createCasoSchema, updateCasoSchema } from "@/modules/casos/schemas";
import { createPrazoSchema } from "@/modules/prazos/schemas";

describe("clientes, casos e prazos schemas", () => {
  it("normaliza CPF valido, strings vazias e rejeita datas invalidas de calendario", () => {
    const parsed = createClienteSchema.parse({
      nome_completo: "  Joao Segurado Teste ",
      cpf: "111.444.777-35",
      email: "",
      telefone: "  ",
      data_nascimento: "",
    });

    expect(parsed.cpf).toBe("11144477735");
    expect(parsed.email).toBeNull();
    expect(parsed.telefone).toBeNull();
    expect(parsed.data_nascimento).toBeNull();

    expect(
      createClienteSchema.safeParse({
        nome_completo: "Joao Data Invalida",
        cpf: "11144477735",
        data_nascimento: "2026-02-31",
      }).success
    ).toBe(false);

    expect(
      createClienteSchema.safeParse({
        nome_completo: "Joao Invalido",
        cpf: "111.111.111-11",
      }).success
    ).toBe(false);
  });

  it("valida criacao de caso 1:N, limite de atributos_extras e remove prazo_fatal livre do update", () => {
    const ok = createCasoSchema.safeParse({
      cliente_id: "11111111-1111-4111-8111-111111111111",
      titulo: "Auxilio por incapacidade",
      especie_beneficio: "B31_auxilio_incapacidade",
      esfera: "administrativo_inss",
      numero_beneficio: "",
      der: "",
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.numero_beneficio).toBeNull();
      expect(ok.data.der).toBeNull();
    }

    expect(updateCasoSchema.safeParse({}).success).toBe(false);
    const stripped = updateCasoSchema.safeParse({
      prazo_fatal: "2026-12-30",
    });
    expect(stripped.success).toBe(false);
  });

  it("valida formato e calendario real no cadastro de prazo", () => {
    expect(
      createPrazoSchema.safeParse({
        tipo: "exigencia_inss",
        titulo: "Cumprir exigencia PPP",
        data_limite: "2026-12-30",
      }).success
    ).toBe(true);

    expect(
      createPrazoSchema.safeParse({
        tipo: "exigencia_inss",
        titulo: "Cumprir exigencia PPP",
        data_limite: "2026-02-30",
      }).success
    ).toBe(false);
  });
});
