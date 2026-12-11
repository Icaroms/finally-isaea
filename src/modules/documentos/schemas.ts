import { z } from "zod";
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  MAX_DOCUMENT_BYTES,
} from "@/infra/storage/magic-bytes";

export const CATEGORIAS_DOCUMENTO = [
  "cnis",
  "laudo_medico",
  "carta_exigencia",
  "procuracao",
  "identificacao",
  "comprovante_residencia",
  "ctps_ppp",
  "processo_administrativo",
  "outro",
] as const;

export type CategoriaDocumento = (typeof CATEGORIAS_DOCUMENTO)[number];

export function sanitizeFilename(rawName: string): string {
  const leaf = rawName.split(/[\\/]/).pop() ?? "";
  const cleaned = leaf
    .replace(/[\x00-\x1f\x7f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, 255);
}

export const uploadInitSchema = z
  .object({
    cliente_id: z.string().uuid("cliente_id invalido.").optional(),
    caso_id: z.string().uuid("caso_id invalido.").nullable().optional(),
    atualizacao_id: z
      .string()
      .uuid("atualizacao_id invalido.")
      .nullable()
      .optional(),
    nome_original: z
      .string()
      .transform(sanitizeFilename)
      .refine(
        (name) => name.length >= 1 && name.length <= 255,
        "Nome do arquivo invalido."
      ),
    categoria_documento: z.enum(CATEGORIAS_DOCUMENTO),
    mime_type: z.enum(ALLOWED_DOCUMENT_MIME_TYPES, {
      error: "Formato nao permitido. Envie apenas PDF, JPG ou PNG.",
    }),
    tamanho_bytes: z
      .number()
      .int("Tamanho do arquivo invalido.")
      .min(1, "Arquivo vazio nao e permitido.")
      .max(MAX_DOCUMENT_BYTES, "Arquivo excede o limite de 50 MB."),
    sha256_hash: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[0-9a-f]{64}$/, "sha256_hash invalido."),
  })
  .superRefine((data, ctx) => {
    if (!data.cliente_id && !data.caso_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Informe caso_id ou cliente_id para anexar o documento.",
        path: ["caso_id"],
      });
    }
  });

export const listDocumentosQuerySchema = z.object({
  categoria: z.enum(CATEGORIAS_DOCUMENTO).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

export const documentAccessSchema = z.object({
  finalidade: z
    .enum(["visualizacao", "download", "renovacao_leitura"])
    .default("visualizacao"),
});

export type UploadInitInput = z.infer<typeof uploadInitSchema>;
export type ListDocumentosQuery = z.infer<typeof listDocumentosQuerySchema>;
export type DocumentAccessInput = z.infer<typeof documentAccessSchema>;
