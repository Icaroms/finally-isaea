import type { SupabaseClient } from "@supabase/supabase-js";
import { getStorageEnv } from "@/infra/env";
import type {
  StorageProviderName,
  StorageService,
} from "@/infra/storage/storage.interface";
import { SupabaseStorageAdapter } from "@/infra/storage/supabase.adapter";

export function createStorageService(
  supabase: SupabaseClient,
  provider?: StorageProviderName
): StorageService {
  const targetProvider = provider ?? getStorageEnv().provider;

  switch (targetProvider) {
    case "supabase":
      return new SupabaseStorageAdapter(supabase);
    case "cloudflare_r2":
      throw new Error("CLOUDFLARE_R2_NOT_ENABLED_YET");
  }
}

export * from "@/infra/storage/storage.interface";
export * from "@/infra/storage/magic-bytes";
