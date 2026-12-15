import { z } from "zod";
import { MESA_VALUES } from "@/shared/previdenciario";

function emptyToNull(value: unknown): unknown {
  if (typeof value === "string" && value.trim() === "") {
    return null;
  }
  return value;
}

export const createCargoSchema = z.object({
  nome: z
    .string()
    .trim()
    .min(2, "Nome do cargo deve ter ao menos 2 caracteres.")
    .max(80, "Nome do cargo excede 80 caracteres."),
  mesa_padrao: z.preprocess(
    emptyToNull,
    z.enum(MESA_VALUES).nullable().optional()
  ),
});

export const assignColaboradorCargoSchema = z.object({
  cargo_funcao_id: z.preprocess(
    emptyToNull,
    z.string().uuid("Cargo invalido.").nullable()
  ),
});

export type CreateCargoInput = z.infer<typeof createCargoSchema>;
export type AssignColaboradorCargoInput = z.infer<
  typeof assignColaboradorCargoSchema
>;
