import { z } from "zod";
import {
  BENEFICIO_CONCRETO_VALUES,
  BENEFICIO_VALUES,
  MESA_VALUES,
} from "@/shared/previdenciario";

function emptyToNull(value: unknown): unknown {
  if (typeof value === "string" && value.trim() === "") {
    return null;
  }
  return value;
}

export const listAtendimentosQuerySchema = z.object({
  data: z.preprocess(
    emptyToNull,
    z.iso.date("Data deve estar no formato AAAA-MM-DD.").nullable().optional()
  ),
  mesa: z.preprocess(emptyToNull, z.enum(MESA_VALUES).nullable().optional()),
});

export const createAtendimentoSchema = z.object({
  cliente_id: z.string().uuid("Cliente invalido."),
  mesa_destino: z.enum(MESA_VALUES),
  beneficio_foco: z.preprocess(
    emptyToNull,
    z.enum(BENEFICIO_VALUES).nullable().optional()
  ),
  observacao_recepcao: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .max(1000, "Observacao da recepcao excede 1000 caracteres.")
      .nullable()
      .optional()
  ),
});

export const finalizarAtendimentoSchema = z.object({
  resumo_atendimento: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .max(4000, "Resumo do atendimento excede 4000 caracteres.")
      .nullable()
      .optional()
  ),
  encaminhar_mesa: z.preprocess(
    emptyToNull,
    z.enum(MESA_VALUES).nullable().optional()
  ),
  beneficios_avaliados: z
    .array(z.enum(BENEFICIO_CONCRETO_VALUES))
    .max(12, "Limite maximo de 12 beneficios.")
    .transform((arr) => Array.from(new Set(arr)))
    .optional(),
  contrato_assinado: z.boolean().nullable().optional(),
  procuracao_assinada: z.boolean().nullable().optional(),
});

export const redirecionarAtendimentoSchema = z.object({
  mesa_destino: z.enum(MESA_VALUES),
  atendente_alvo_id: z.preprocess(
    emptyToNull,
    z.string().uuid("Colaborador alvo invalido.").nullable().optional()
  ),
});

export const cancelarAtendimentoSchema = z.object({
  motivo: z
    .string()
    .trim()
    .min(3, "Informe o motivo do cancelamento (minimo 3 caracteres).")
    .max(500, "Motivo excede 500 caracteres."),
});

export type ListAtendimentosQuery = z.infer<typeof listAtendimentosQuerySchema>;
export type CreateAtendimentoInput = z.infer<typeof createAtendimentoSchema>;
export type FinalizarAtendimentoInput = z.infer<
  typeof finalizarAtendimentoSchema
>;
export type CancelarAtendimentoInput = z.infer<
  typeof cancelarAtendimentoSchema
>;
export type RedirecionarAtendimentoInput = z.infer<
  typeof redirecionarAtendimentoSchema
>;
