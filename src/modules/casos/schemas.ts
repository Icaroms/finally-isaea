import { z } from "zod";

function emptyToNull(value: unknown): unknown {
  if (typeof value === "string" && value.trim() === "") {
    return null;
  }
  return value;
}

export const especieBeneficioSchema = z.enum([
  "B31_auxilio_incapacidade",
  "B32_aposentadoria_incapacidade",
  "B41_aposentadoria_idade",
  "B42_aposentadoria_tempo",
  "B46_aposentadoria_especial",
  "B87_bpc_deficiencia",
  "B88_bpc_idoso",
  "B21_pensao_morte",
  "B91_auxilio_acidente",
  "revisao",
  "planejamento",
  "outro",
]);

export type EspecieBeneficio = z.infer<typeof especieBeneficioSchema>;

export const esferaCasoSchema = z.enum([
  "administrativo_inss",
  "recursal_crps",
  "judicial",
]);

export type EsferaCaso = z.infer<typeof esferaCasoSchema>;

export const statusCasoSchema = z.enum([
  "triagem",
  "aguardando_documentos",
  "em_analise",
  "protocolado_inss",
  "em_exigencia",
  "aguardando_pericia",
  "concedido",
  "indeferido_recurso",
  "arquivado",
]);

export type StatusCaso = z.infer<typeof statusCasoSchema>;

export const atributosExtrasSchema = z
  .object({
    schema_version: z.literal(1),
  })
  .catchall(z.union([z.string().max(500), z.number(), z.boolean(), z.null()]))
  .refine(
    (obj) =>
      Object.keys(obj).length <= 32 &&
      new TextEncoder().encode(JSON.stringify(obj)).length <= 16384,
    "atributos_extras excede o limite de chaves ou 16 KB."
  );

const isoDateOptionalSchema = z.preprocess(
  emptyToNull,
  z.iso.date("Data deve estar no formato AAAA-MM-DD.").nullable().optional()
);

const nullableUuidSchema = z.preprocess(
  emptyToNull,
  z.string().uuid("Identificador invalido.").nullable().optional()
);

const nullableShortText = (max: number) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable().optional());

export const createCasoSchema = z.object({
  cliente_id: z.string().uuid("Cliente invalido."),
  titulo: z
    .string()
    .trim()
    .min(3, "Titulo do caso deve ter ao menos 3 caracteres.")
    .max(180, "Titulo excede 180 caracteres."),
  especie_beneficio: especieBeneficioSchema,
  esfera: esferaCasoSchema.default("administrativo_inss"),
  status: statusCasoSchema.default("triagem"),
  numero_beneficio: nullableShortText(40),
  protocolo_inss: nullableShortText(60),
  numero_processo: nullableShortText(60),
  der: isoDateOptionalSchema,
  prazo_fatal: isoDateOptionalSchema,
  responsavel_id: nullableUuidSchema,
  atributos_extras: atributosExtrasSchema.optional(),
});

export type CreateCasoInput = z.infer<typeof createCasoSchema>;

export const updateCasoSchema = z
  .object({
    titulo: z.string().trim().min(3).max(180).optional(),
    especie_beneficio: especieBeneficioSchema.optional(),
    esfera: esferaCasoSchema.optional(),
    status: statusCasoSchema.optional(),
    numero_beneficio: nullableShortText(40),
    protocolo_inss: nullableShortText(60),
    numero_processo: nullableShortText(60),
    der: isoDateOptionalSchema,
    responsavel_id: nullableUuidSchema,
    atributos_extras: atributosExtrasSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Informe ao menos um campo para atualizar.",
  });

export type UpdateCasoInput = z.infer<typeof updateCasoSchema>;

export const listCasosFilterSchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: statusCasoSchema.optional(),
  filtro: z
    .enum(["todos", "meus_casos", "em_exigencia", "vencendo_7d"])
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export type ListCasosFilter = z.infer<typeof listCasosFilterSchema>;
