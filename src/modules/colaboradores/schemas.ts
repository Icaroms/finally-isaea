import { z } from "zod";

export const papelColaboradorSchema = z.enum([
  "admin",
  "advogado",
  "analista",
  "atendimento",
  "estagiario",
]);

export type PapelColaborador = z.infer<typeof papelColaboradorSchema>;

export const uuidParamSchema = z.string().uuid();

export const inviteColaboradorSchema = z.object({
  nome_completo: z
    .string()
    .trim()
    .min(3, "Nome completo deve ter ao menos 3 caracteres.")
    .max(150, "Nome completo excede 150 caracteres."),
  email: z
    .string()
    .trim()
    .email("Informe um e-mail corporativo valido.")
    .transform((value) => value.toLowerCase()),
  papel: papelColaboradorSchema,
});

export type InviteColaboradorInput = z.infer<typeof inviteColaboradorSchema>;

export const updateColaboradorPapelSchema = z.object({
  papel: papelColaboradorSchema,
});

export type UpdateColaboradorPapelInput = z.infer<
  typeof updateColaboradorPapelSchema
>;

export const offboardColaboradorSchema = z.object({
  motivo: z
    .string()
    .trim()
    .min(3, "Informe o motivo do desligamento (minimo 3 caracteres).")
    .max(300, "Motivo excede 300 caracteres."),
});

export type OffboardColaboradorInput = z.infer<
  typeof offboardColaboradorSchema
>;
