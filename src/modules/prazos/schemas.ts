import { z } from "zod";

function emptyToNull(value: unknown): unknown {
  if (typeof value === "string" && value.trim() === "") {
    return null;
  }
  return value;
}

export const tipoPrazoSchema = z.enum([
  "exigencia_inss",
  "pericia_medica",
  "avaliacao_social",
  "audiencia",
  "prazo_recursal",
  "outro",
]);

export type TipoPrazo = z.infer<typeof tipoPrazoSchema>;

export const statusPrazoSchema = z.enum([
  "pendente",
  "concluido",
  "cancelado",
]);

export type StatusPrazo = z.infer<typeof statusPrazoSchema>;

const isoDateSchema = z.iso.date("Data deve estar no formato AAAA-MM-DD.");

export const createPrazoSchema = z.object({
  tipo: tipoPrazoSchema,
  titulo: z
    .string()
    .trim()
    .min(3, "Titulo do prazo deve ter ao menos 3 caracteres.")
    .max(180, "Titulo excede 180 caracteres."),
  descricao: z.preprocess(
    emptyToNull,
    z.string().trim().max(2000).nullable().optional()
  ),
  data_limite: isoDateSchema,
  responsavel_id: z.preprocess(
    emptyToNull,
    z.string().uuid("Responsavel invalido.").nullable().optional()
  ),
});

export type CreatePrazoInput = z.infer<typeof createPrazoSchema>;

export const updatePrazoSchema = z
  .object({
    status: statusPrazoSchema.optional(),
    data_limite: isoDateSchema.optional(),
    titulo: z.string().trim().min(3).max(180).optional(),
    descricao: z.preprocess(
      emptyToNull,
      z.string().trim().max(2000).nullable().optional()
    ),
    responsavel_id: z.preprocess(
      emptyToNull,
      z.string().uuid("Responsavel invalido.").nullable().optional()
    ),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Informe ao menos um campo para atualizar o prazo.",
  });

export type UpdatePrazoInput = z.infer<typeof updatePrazoSchema>;
