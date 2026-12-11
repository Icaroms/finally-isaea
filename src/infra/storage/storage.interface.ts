import type { AllowedDocumentMimeType } from "@/infra/storage/magic-bytes";

export type StorageProviderName = "supabase" | "cloudflare_r2";

export interface SignedUploadDescriptor {
  signedUrl: string;
  method: "PUT";
  uploadMode: "supabase-multipart" | "raw-put";
  headers: Record<string, string>;
  expiresInSeconds: number;
}

export interface ObjectVerificationInput {
  bucket: string;
  key: string;
  expectedMimeType: AllowedDocumentMimeType;
  expectedSizeBytes: number;
  expectedSha256: string;
}

export interface ObjectVerificationResult {
  ok: boolean;
  reason?: string;
  actualBytes?: number;
  actualSha256?: string;
}

export interface StorageService {
  readonly provider: StorageProviderName;

  createSignedUpload(params: {
    bucket: string;
    key: string;
    mimeType: AllowedDocumentMimeType;
  }): Promise<SignedUploadDescriptor>;

  inspectAndVerifyObject(
    input: ObjectVerificationInput
  ): Promise<ObjectVerificationResult>;

  createSignedReadUrl(params: {
    bucket: string;
    key: string;
    expiresInSeconds: number;
    downloadFilename?: string;
  }): Promise<string>;

  deleteObject(params: { bucket: string; key: string }): Promise<void>;
}
