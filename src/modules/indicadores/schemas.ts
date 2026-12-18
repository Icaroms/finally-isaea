import { z } from "zod";

function emptyToNull(value: unknown): unknown {
  if (typeof value === "string" && value.trim() === "") {
    return null;
  }
  return value;
}

export const createIndicadorSchema = z.object({
  nome: z
    .string()
    .trim()
    .min(2, "Nome do indicador deve ter ao menos 2 caracteres.")
    .max(120, "Nome do indicador excede 120 caracteres."),
  telefone: z.preprocess(
    emptyToNull,
    z.string().trim().max(30, "Telefone excede 30 caracteres.").nullable().optional()
  ),
  observacoes: z.preprocess(
    emptyToNull,
    z.string().trim().max(500, "Observacoes excedem 500 caracteres.").nullable().optional()
  ),
  engajado: z.boolean().optional(),
});

export type CreateIndicadorInput = z.infer<typeof createIndicadorSchema>;
