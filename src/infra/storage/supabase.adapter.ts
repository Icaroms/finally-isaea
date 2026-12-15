import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  hasValidMagicBytes,
  MAX_DOCUMENT_BYTES,
} from "@/infra/storage/magic-bytes";
import type {
  ObjectVerificationInput,
  ObjectVerificationResult,
  SignedUploadDescriptor,
  StorageService,
} from "@/infra/storage/storage.interface";

const UPLOAD_SIGN_TTL_SECONDS = 7200; // Padrao do Supabase Storage signed upload token
const INTERNAL_VERIFY_TTL_SECONDS = 60;
const MAGIC_SAMPLE_MAX_BYTES = 16;
const VERIFY_FETCH_TIMEOUT_MS = 30_000;

export class SupabaseStorageAdapter implements StorageService {
  readonly provider = "supabase" as const;

  constructor(private readonly supabase: SupabaseClient) {}

  async createSignedUpload(params: {
    bucket: string;
    key: string;
    mimeType: "application/pdf" | "image/jpeg" | "image/png";
  }): Promise<SignedUploadDescriptor> {
    const { data, error } = await this.supabase.storage
      .from(params.bucket)
      .createSignedUploadUrl(params.key, { upsert: false });

    if (error || !data?.signedUrl) {
      throw new Error("STORAGE_SIGNED_UPLOAD_FAILED");
    }

    return {
      signedUrl: data.signedUrl,
      method: "PUT",
      uploadMode: "supabase-multipart",
      headers: {
        "x-upsert": "false",
      },
      expiresInSeconds: UPLOAD_SIGN_TTL_SECONDS,
    };
  }

  async inspectAndVerifyObject(
    input: ObjectVerificationInput
  ): Promise<ObjectVerificationResult> {
    const { data: signed, error: signError } = await this.supabase.storage
      .from(input.bucket)
      .createSignedUrl(input.key, INTERNAL_VERIFY_TTL_SECONDS);

    if (signError || !signed?.signedUrl) {
      return {
        ok: false,
        reason: "objeto_nao_encontrado_no_storage",
      };
    }

    // Passagem unica de streaming com timeout explicito (evita hang de reader.cancel em Range)
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), VERIFY_FETCH_TIMEOUT_MS);

    try {
      let streamResponse: Response;
      try {
        streamResponse = await fetch(signed.signedUrl, {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });
      } catch {
        return {
          ok: false,
          reason: "erro_rede_ao_inspecionar_objeto",
        };
      }

      if (!streamResponse.ok || !streamResponse.body) {
        return {
          ok: false,
          reason: "objeto_indisponivel_para_inspecao",
        };
      }

      const rawContentLength = streamResponse.headers.get("content-length");
      const parsedLength =
        rawContentLength !== null && rawContentLength.trim() !== ""
          ? Number(rawContentLength)
          : null;

      if (
        parsedLength !== null &&
        Number.isSafeInteger(parsedLength) &&
        (parsedLength <= 0 ||
          parsedLength > MAX_DOCUMENT_BYTES ||
          parsedLength !== input.expectedSizeBytes)
      ) {
        controller.abort();
        return {
          ok: false,
          reason: "tamanho_divergente_do_declarado",
          actualBytes: parsedLength,
        };
      }

      const hash = createHash("sha256");
      const headerBuffer = new Uint8Array(MAGIC_SAMPLE_MAX_BYTES);
      let headerBytes = 0;
      let magicChecked = false;
      let totalBytes = 0;

      const reader = streamResponse.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;

          if (headerBytes < MAGIC_SAMPLE_MAX_BYTES) {
            const copyLen = Math.min(
              MAGIC_SAMPLE_MAX_BYTES - headerBytes,
              value.byteLength
            );
            headerBuffer.set(value.subarray(0, copyLen), headerBytes);
            headerBytes += copyLen;
          }

          if (!magicChecked && headerBytes >= 8) {
            magicChecked = true;
            if (
              !hasValidMagicBytes(
                headerBuffer.subarray(0, headerBytes),
                input.expectedMimeType
              )
            ) {
              controller.abort();
              return {
                ok: false,
                reason: "assinatura_binaria_incompativel_com_mime_type",
              };
            }
          }

          totalBytes += value.byteLength;
          if (totalBytes > MAX_DOCUMENT_BYTES) {
            controller.abort();
            return {
              ok: false,
              reason: "arquivo_excede_limite_ou_erro_stream",
            };
          }

          hash.update(value);
        }
      } catch {
        return {
          ok: false,
          reason: "arquivo_excede_limite_ou_erro_stream",
        };
      } finally {
        reader.releaseLock();
      }

      if (
        !magicChecked &&
        !hasValidMagicBytes(
          headerBuffer.subarray(0, headerBytes),
          input.expectedMimeType
        )
      ) {
        return {
          ok: false,
          reason: "assinatura_binaria_incompativel_com_mime_type",
        };
      }

      if (totalBytes !== input.expectedSizeBytes) {
        return {
          ok: false,
          reason: "tamanho_stream_divergente",
          actualBytes: totalBytes,
        };
      }

      const sha256 = hash.digest("hex");
      if (sha256 !== input.expectedSha256.toLowerCase()) {
        return {
          ok: false,
          reason: "sha256_divergente",
          actualBytes: totalBytes,
          actualSha256: sha256,
        };
      }

      return {
        ok: true,
        actualBytes: totalBytes,
        actualSha256: sha256,
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async createSignedReadUrl(params: {
    bucket: string;
    key: string;
    expiresInSeconds: number;
    downloadFilename?: string;
  }): Promise<string> {
    const { data, error } = await this.supabase.storage
      .from(params.bucket)
      .createSignedUrl(
        params.key,
        params.expiresInSeconds,
        params.downloadFilename ? { download: params.downloadFilename } : undefined
      );

    if (error || !data?.signedUrl) {
      throw new Error("STORAGE_SIGNED_READ_FAILED");
    }

    return data.signedUrl;
  }

  async deleteObject(params: { bucket: string; key: string }): Promise<void> {
    const { error } = await this.supabase.storage
      .from(params.bucket)
      .remove([params.key]);

    if (error) {
      throw new Error("STORAGE_DELETE_FAILED");
    }
  }
}
