import { z } from "zod";
import { TAG_ATENDIMENTO_VALUES } from "@/shared/previdenciario";

export const TIPOS_EVENTO_CHAT = [
  "nota_interna",
  "andamento_inss",
  "andamento_judicial",
  "atendimento_cliente",
  "exigencia",
  "documento",
] as const;

export type TipoEventoChat = (typeof TIPOS_EVENTO_CHAT)[number];

export const createChatSchema = z.object({
  mensagem: z
    .string()
    .trim()
    .min(1, "Digite uma mensagem para registrar na timeline.")
    .max(8000, "Mensagem excede 8000 caracteres."),
  tipo_evento: z.enum(TIPOS_EVENTO_CHAT).default("nota_interna"),
  tag_atendimento: z.enum(TAG_ATENDIMENTO_VALUES).default("geral"),
  fixada: z.boolean().default(false),
});

export const updateChatFixadaSchema = z.object({
  fixada: z.boolean(),
});

export const listChatQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

export type CreateChatInput = z.infer<typeof createChatSchema>;
export type UpdateChatFixadaInput = z.infer<typeof updateChatFixadaSchema>;
export type ListChatQuery = z.infer<typeof listChatQuerySchema>;
