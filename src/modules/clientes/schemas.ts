import { z } from "zod";
import { isValidCpf, normalizeCpf } from "@/shared/cpf";
import { getSaoPauloDateIso } from "@/shared/dates";

function emptyToNull(value: unknown): unknown {
  if (typeof value === "string" && value.trim() === "") {
    return null;
  }
  return value;
}

const isoDateOptionalSchema = z.preprocess(
  emptyToNull,
  z.iso.date("Data deve estar no formato AAAA-MM-DD.").nullable().optional()
);

export const createClienteSchema = z.object({
  nome_completo: z
    .string()
    .trim()
    .min(3, "Nome completo deve ter ao menos 3 caracteres.")
    .max(160, "Nome completo excede 160 caracteres."),
  cpf: z
    .string()
    .trim()
    .transform(normalizeCpf)
    .refine(isValidCpf, "CPF invalido."),
  data_nascimento: isoDateOptionalSchema.refine(
    (val) => !val || val <= getSaoPauloDateIso(0),
    "Data de nascimento nao pode ser futura."
  ),
  telefone: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .max(30, "Telefone excede 30 caracteres.")
      .nullable()
      .optional()
  ),
  email: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .email("E-mail invalido.")
      .transform((v) => v.toLowerCase())
      .nullable()
      .optional()
  ),
  observacoes_gerais: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .max(2000, "Observacoes excedem 2000 caracteres.")
      .nullable()
      .optional()
  ),
});

export type CreateClienteInput = z.infer<typeof createClienteSchema>;

export const softDeleteMotivoSchema = z.object({
  motivo: z
    .string()
    .trim()
    .min(3, "Informe o motivo da exclusao (minimo 3 caracteres).")
    .max(300, "Motivo excede 300 caracteres."),
});

export type SoftDeleteMotivoInput = z.infer<typeof softDeleteMotivoSchema>;
