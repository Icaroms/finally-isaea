import { describe, expect, it } from "vitest";
import { isValidCpf, maskCpf, normalizeCpf } from "@/shared/cpf";

describe("cpf helper", () => {
  it("normaliza CPF removendo pontuacao", () => {
    expect(normalizeCpf("111.444.777-35")).toBe("11144477735");
  });

  it("valida digitos verificadores e rejeita sequencias repetidas", () => {
    expect(isValidCpf("111.444.777-35")).toBe(true);
    expect(isValidCpf("11144477734")).toBe(false);
    expect(isValidCpf("00000000000")).toBe(false);
    expect(isValidCpf("123")).toBe(false);
  });

  it("mascara CPF mantendo apenas blocos intermediarios", () => {
    expect(maskCpf("11144477735")).toBe("***.444.777-**");
  });
});
