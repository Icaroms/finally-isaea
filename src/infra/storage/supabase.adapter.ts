import type { SupabaseClient } from "@supabase/supabase-js";
import {
  hasValidMagicBytes,
  hashAndCountStream,
  MAX_DOCUMENT_BYTES,
  parseContentRangeTotalBytes,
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

async function readPrefixBytes(
  response: Response,
  maxBytes: number = MAGIC_SAMPLE_MAX_BYTES
): Promise<Uint8Array> {
  if (!response.body) {
    return new Uint8Array(0);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      const remaining = maxBytes - total;
      const slice =
        value.byteLength > remaining ? value.subarray(0, remaining) : value;
      chunks.push(slice);
      total += slice.byteLength;
    }

    await reader.cancel("Prefix read complete");
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return combined;
}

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

    // 1. Inspeciona no maximo os primeiros 16 bytes + tamanho total sem carregar arquivo em RAM
    let headResponse: Response;
    try {
      headResponse = await fetch(signed.signedUrl, {
        method: "GET",
        headers: {
          Range: "bytes=0-15",
        },
        cache: "no-store",
      });
    } catch {
      return {
        ok: false,
        reason: "erro_rede_ao_inspecionar_objeto",
      };
    }

    if (!headResponse.ok && headResponse.status !== 206) {
      return {
        ok: false,
        reason: "objeto_indisponivel_para_inspecao",
      };
    }

    const totalFromRange = parseContentRangeTotalBytes(
      headResponse.headers.get("content-range")
    );
    const rawContentLength = headResponse.headers.get("content-length");
    const parsedLength =
      rawContentLength !== null && rawContentLength.trim() !== ""
        ? Number(rawContentLength)
        : null;
    const remoteSize =
      totalFromRange ??
      (headResponse.status === 200 &&
      parsedLength !== null &&
      Number.isSafeInteger(parsedLength)
        ? parsedLength
        : null);

    if (
      remoteSize !== null &&
      (remoteSize <= 0 ||
        remoteSize > MAX_DOCUMENT_BYTES ||
        remoteSize !== input.expectedSizeBytes)
    ) {
      return {
        ok: false,
        reason: "tamanho_divergente_do_declarado",
        actualBytes: remoteSize,
      };
    }

    let headerBuffer: Uint8Array;
    try {
      headerBuffer = await readPrefixBytes(headResponse, MAGIC_SAMPLE_MAX_BYTES);
    } catch {
      return {
        ok: false,
        reason: "erro_leitura_cabecalho_binario",
      };
    }

    if (!hasValidMagicBytes(headerBuffer, input.expectedMimeType)) {
      return {
        ok: false,
        reason: "assinatura_binaria_incompativel_com_mime_type",
      };
    }

    // 2. Streaming chunk-a-chunk do arquivo completo para validar tamanho real e SHA-256
    let streamResponse: Response;
    try {
      streamResponse = await fetch(signed.signedUrl, {
        method: "GET",
        cache: "no-store",
      });
    } catch {
      return {
        ok: false,
        reason: "erro_rede_leitura_stream_storage",
      };
    }

    if (!streamResponse.ok || !streamResponse.body) {
      return {
        ok: false,
        reason: "falha_leitura_stream_storage",
      };
    }

    try {
      const { sha256, totalBytes } = await hashAndCountStream(
        streamResponse.body,
        MAX_DOCUMENT_BYTES
      );

      if (totalBytes !== input.expectedSizeBytes) {
        return {
          ok: false,
          reason: "tamanho_stream_divergente",
          actualBytes: totalBytes,
        };
      }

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
    } catch {
      return {
        ok: false,
        reason: "arquivo_excede_limite_ou_erro_stream",
      };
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
