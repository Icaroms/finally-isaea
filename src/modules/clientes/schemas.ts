import { z } from "zod";
import { isValidCpf, normalizeCpf } from "@/shared/cpf";
import { getSaoPauloDateIso } from "@/shared/dates";
import {
  BENEFICIO_CONCRETO_VALUES,
  BENEFICIO_VALUES,
  CADUNICO_STATUS_VALUES,
  GOVBR_SITUACAO_VALUES,
  isValidCid10,
  normalizeCid10,
  normalizeUpperName,
  REPRESENTANTE_TIPO_VALUES,
  TELEFONE_TIPO_VALUES,
} from "@/shared/previdenciario";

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

const cidOptionalSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .trim()
    .transform(normalizeCid10)
    .refine(isValidCid10, "CID-10 invalido. Exemplo: M54.5 ou F32.")
    .nullable()
    .optional()
);

const cidsSecundariosSchema = z
  .array(
    z
      .string()
      .trim()
      .transform(normalizeCid10)
      .refine(isValidCid10, "CID-10 secundario invalido.")
  )
  .max(10, "Limite maximo de 10 CIDs secundarios.")
  .transform((arr) => Array.from(new Set(arr)))
  .optional();

const telefoneAdicionalSchema = z.object({
  numero: z.string().trim().min(8, "Telefone adicional invalido.").max(30),
  tipo: z.enum(TELEFONE_TIPO_VALUES).default("acompanhante"),
  nome: z.preprocess(emptyToNull, z.string().trim().max(120).nullable().optional()),
  vinculo: z.preprocess(emptyToNull, z.string().trim().max(60).nullable().optional()),
});

const clienteExtFieldsShape = {
  telefone_tipo: z.enum(TELEFONE_TIPO_VALUES).optional(),
  telefone_acompanhante: z.preprocess(
    emptyToNull,
    z.string().trim().max(30, "Telefone do acompanhante excede 30 caracteres.").nullable().optional()
  ),
  nome_acompanhante: z.preprocess(
    emptyToNull,
    z.string().trim().max(120, "Nome do acompanhante excede 120 caracteres.").nullable().optional()
  ),
  vinculo_acompanhante: z.preprocess(
    emptyToNull,
    z.string().trim().max(60, "Vinculo do acompanhante excede 60 caracteres.").nullable().optional()
  ),
  telefones_adicionais: z
    .array(telefoneAdicionalSchema)
    .max(10, "Limite maximo de 10 telefones adicionais.")
    .optional(),
  cadunico_status: z.enum(CADUNICO_STATUS_VALUES).optional(),
  cadunico_ultima_atualizacao: isoDateOptionalSchema.refine(
    (val) => !val || val <= getSaoPauloDateIso(0),
    "Data do Cadastro Unico nao pode ser futura."
  ),
  indicador_id: z.preprocess(
    emptyToNull,
    z.string().uuid("Indicador invalido.").nullable().optional()
  ),
  indicador_avulso: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .min(2, "Nome do indicador deve ter ao menos 2 caracteres.")
      .max(120, "Nome do indicador excede 120 caracteres.")
      .nullable()
      .optional()
  ),
  cid_principal: cidOptionalSchema,
  cids_secundarios: cidsSecundariosSchema,
  beneficio_interesse: z.preprocess(
    emptyToNull,
    z.enum(BENEFICIO_VALUES).nullable().optional()
  ),
  beneficios_avaliados: z
    .array(z.enum(BENEFICIO_CONCRETO_VALUES))
    .max(12, "Limite maximo de 12 beneficios.")
    .transform((arr) => Array.from(new Set(arr)))
    .optional(),
  possui_representante: z.boolean().optional(),
  representante_tipo: z.preprocess(
    emptyToNull,
    z.enum(REPRESENTANTE_TIPO_VALUES).nullable().optional()
  ),
  representante_nome: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .max(160, "Nome do representante excede 160 caracteres.")
      .transform(normalizeUpperName)
      .nullable()
      .optional()
  ),
  representante_vinculo: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .max(60, "Vinculo do representante excede 60 caracteres.")
      .nullable()
      .optional()
  ),
  representante_cpf: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .transform(normalizeCpf)
      .refine(isValidCpf, "CPF do representante invalido.")
      .nullable()
      .optional()
  ),
  govbr_situacao: z.enum(GOVBR_SITUACAO_VALUES).optional(),
  govbr_observacao: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .max(500, "Observacao Gov.br excede 500 caracteres.")
      .nullable()
      .optional()
  ),
  sem_indicador: z.boolean().optional(),
};

export const createClienteSchema = z
  .object({
    nome_completo: z
      .string()
      .trim()
      .min(3, "Nome completo deve ter ao menos 3 caracteres.")
      .max(160, "Nome completo excede 160 caracteres.")
      .transform(normalizeUpperName),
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
    ...clienteExtFieldsShape,
  })
  .superRefine((data, ctx) => {
    const cadStatus = data.cadunico_status ?? "nao_informado";
    if (cadStatus === "possui" && !data.cadunico_ultima_atualizacao) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cadunico_ultima_atualizacao"],
        message: "Informe a data da ultima atualizacao do Cadastro Unico.",
      });
    }
    if (cadStatus !== "possui" && data.cadunico_ultima_atualizacao) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cadunico_ultima_atualizacao"],
        message: "Remova a data do CadUnico quando o status nao for 'possui'.",
      });
    }
    if (data.indicador_id && data.indicador_avulso) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["indicador_avulso"],
        message: "Escolha um indicador fixo OU informe um indicador avulso.",
      });
    }
    if (data.possui_representante && !data.representante_nome) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["representante_nome"],
        message: "Informe o nome do Representante Legal ou Curador.",
      });
    }
  });

export type CreateClienteInput = z.infer<typeof createClienteSchema>;

export const updateClienteSchema = z
  .object({
    nome_completo: z
      .string()
      .trim()
      .min(3, "Nome completo deve ter ao menos 3 caracteres.")
      .max(160, "Nome completo excede 160 caracteres.")
      .transform(normalizeUpperName)
      .optional(),
    data_nascimento: isoDateOptionalSchema.refine(
      (val) => !val || val <= getSaoPauloDateIso(0),
      "Data de nascimento nao pode ser futura."
    ),
    telefone: z.preprocess(
      emptyToNull,
      z.string().trim().max(30, "Telefone excede 30 caracteres.").nullable().optional()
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
      z.string().trim().max(2000, "Observacoes excedem 2000 caracteres.").nullable().optional()
    ),
    contrato_assinado: z.boolean().optional(),
    procuracao_assinada: z.boolean().optional(),
    ...clienteExtFieldsShape,
  })
  .superRefine((data, ctx) => {
    if (data.cadunico_status === "possui" && !data.cadunico_ultima_atualizacao) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cadunico_ultima_atualizacao"],
        message: "Informe a data da ultima atualizacao do Cadastro Unico.",
      });
    }
    if (
      data.cadunico_status &&
      data.cadunico_status !== "possui" &&
      data.cadunico_ultima_atualizacao
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cadunico_ultima_atualizacao"],
        message: "Remova a data do CadUnico quando o status nao for 'possui'.",
      });
    }
    if (data.indicador_id && data.indicador_avulso) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["indicador_avulso"],
        message: "Escolha um indicador fixo OU informe um indicador avulso.",
      });
    }
    if (data.possui_representante && !data.representante_nome) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["representante_nome"],
        message: "Informe o nome do Representante Legal ou Curador.",
      });
    }
  });

export type UpdateClienteInput = z.infer<typeof updateClienteSchema>;

export const listCarteiraQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  beneficio: z.enum(BENEFICIO_VALUES).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export type ListCarteiraQuery = z.infer<typeof listCarteiraQuerySchema>;

export const softDeleteMotivoSchema = z.object({
  motivo: z
    .string()
    .trim()
    .min(3, "Informe o motivo da exclusao (minimo 3 caracteres).")
    .max(300, "Motivo excede 300 caracteres."),
});

export type SoftDeleteMotivoInput = z.infer<typeof softDeleteMotivoSchema>;
