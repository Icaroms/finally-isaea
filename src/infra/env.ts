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
  provider: "google" | "gateway" | null;
  modelIds: string[];
  reason?: "MISSING_MODEL_ID" | "INVALID_MODEL_ID" | "MISSING_AI_AUTH";
}

const aiModelIdSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9._-]+(?:\/[a-z0-9._-]+)?$/i);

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
  const rawModels = [
    ...(process.env.AI_MODEL_ID ?? "").split(","),
    ...(process.env.AI_FALLBACK_MODEL_ID ?? "").split(","),
  ]
    .map((m) => m.trim())
    .filter(Boolean);

  if (rawModels.length === 0) {
    return {
      configured: false,
      provider: null,
      modelIds: [],
      reason: "MISSING_MODEL_ID",
    };
  }

  const validModels: string[] = [];
  for (const m of rawModels) {
    const parsed = aiModelIdSchema.safeParse(m);
    if (!parsed.success) {
      return {
        configured: false,
        provider: null,
        modelIds: [],
        reason: "INVALID_MODEL_ID",
      };
    }
    if (!validModels.includes(parsed.data)) {
      validModels.push(parsed.data);
    }
  }

  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()) {
    return {
      configured: true,
      provider: "google",
      modelIds: validModels.map((m) => m.replace(/^google\//i, "")),
    };
  }

  const hasGatewayAuth = Boolean(
    process.env.AI_GATEWAY_API_KEY?.trim() ||
      process.env.VERCEL_OIDC_TOKEN?.trim() ||
      process.env.VERCEL === "1"
  );

  if (!hasGatewayAuth) {
    return {
      configured: false,
      provider: null,
      modelIds: [],
      reason: "MISSING_AI_AUTH",
    };
  }

  return {
    configured: true,
    provider: "gateway",
    modelIds: validModels,
  };
}
