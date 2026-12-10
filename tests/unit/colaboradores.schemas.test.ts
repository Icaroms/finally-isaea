import { describe, expect, it } from "vitest";
import {
  inviteColaboradorSchema,
  offboardColaboradorSchema,
  updateColaboradorPapelSchema,
} from "@/modules/colaboradores/schemas";

describe("colaboradores schemas", () => {
  it("normaliza e-mail e valida convite valido", () => {
    const parsed = inviteColaboradorSchema.parse({
      nome_completo: "  Maria Silva  ",
      email: "Maria.Silva@Escritorio.Local",
      papel: "advogado",
    });

    expect(parsed).toEqual({
      nome_completo: "Maria Silva",
      email: "maria.silva@escritorio.local",
      papel: "advogado",
    });
  });

  it("rejeita papel fora da lista permitida", () => {
    const result = updateColaboradorPapelSchema.safeParse({
      papel: "superadmin",
    });
    expect(result.success).toBe(false);
  });

  it("exige motivo minimo no offboarding", () => {
    expect(offboardColaboradorSchema.safeParse({ motivo: "ab" }).success).toBe(
      false
    );
    expect(
      offboardColaboradorSchema.safeParse({ motivo: "Fim de contrato" }).success
    ).toBe(true);
  });
});
