import { z } from "zod";

const serverEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).optional(),
});

const storageEnvSchema = z.object({
  STORAGE_PROVIDER: z
    .enum(["supabase", "cloudflare_r2"])
    .default("supabase"),
  STORAGE_BUCKET_DOCUMENTOS: z
    .string()
    .trim()
    .min(1)
    .default("documentos-privados"),
});

export interface PublicSupabaseEnv {
  appUrl: string;
  supabaseUrl: string;
  supabaseKey: string;
}

export interface StorageEnv {
  provider: "supabase" | "cloudflare_r2";
  bucketDocumentos: string;
}

export interface AiEnv {
  configured: boolean;
  modelId: string | null;
}

const aiModelIdSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9-]+\/[a-z0-9._-]+$/i);

export function getPublicSupabaseEnv(): PublicSupabaseEnv {
  const parsed = serverEnvSchema.safeParse({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });

  if (!parsed.success) {
    throw new Error(
      "Configuracao de ambiente invalida para Supabase/App URL."
    );
  }

  const supabaseKey =
    parsed.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    parsed.data.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseKey) {
    throw new Error(
      "Defina NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ou NEXT_PUBLIC_SUPABASE_ANON_KEY."
    );
  }

  return {
    appUrl: parsed.data.NEXT_PUBLIC_APP_URL,
    supabaseUrl: parsed.data.NEXT_PUBLIC_SUPABASE_URL,
    supabaseKey,
  };
}

export function getStorageEnv(): StorageEnv {
  const parsed = storageEnvSchema.safeParse({
    STORAGE_PROVIDER: process.env.STORAGE_PROVIDER || undefined,
    STORAGE_BUCKET_DOCUMENTOS:
      process.env.STORAGE_BUCKET_DOCUMENTOS || undefined,
  });

  if (!parsed.success) {
    throw new Error("Configuracao de ambiente invalida para Storage.");
  }

  return {
    provider: parsed.data.STORAGE_PROVIDER,
    bucketDocumentos: parsed.data.STORAGE_BUCKET_DOCUMENTOS,
  };
}

export function getAiEnv(): AiEnv {
  const rawModel = process.env.AI_MODEL_ID?.trim() ?? "";
  const parsedModel = aiModelIdSchema.safeParse(rawModel);
  const hasAuth = Boolean(
    process.env.AI_GATEWAY_API_KEY?.trim() ||
      process.env.VERCEL_OIDC_TOKEN?.trim()
  );

  if (!parsedModel.success || !hasAuth) {
    return {
      configured: false,
      modelId: null,
    };
  }

  return {
    configured: true,
    modelId: parsedModel.data,
  };
}
