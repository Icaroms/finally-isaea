import { createHash } from "node:crypto";

export const ALLOWED_DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
] as const;

export type AllowedDocumentMimeType =
  (typeof ALLOWED_DOCUMENT_MIME_TYPES)[number];

export const MAX_DOCUMENT_BYTES = 52_428_800; // 50 MB

export function mimeTypeToExtension(
  mimeType: AllowedDocumentMimeType
): "pdf" | "jpg" | "png" {
  switch (mimeType) {
    case "application/pdf":
      return "pdf";
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
  }
}

export function hasValidMagicBytes(
  header: Uint8Array,
  mimeType: AllowedDocumentMimeType
): boolean {
  if (mimeType === "application/pdf") {
    // %PDF-
    return (
      header.length >= 5 &&
      header[0] === 0x25 &&
      header[1] === 0x50 &&
      header[2] === 0x44 &&
      header[3] === 0x46 &&
      header[4] === 0x2d
    );
  }

  if (mimeType === "image/jpeg") {
    // SOI + marker prefix FF D8 FF
    return (
      header.length >= 3 &&
      header[0] === 0xff &&
      header[1] === 0xd8 &&
      header[2] === 0xff
    );
  }

  if (mimeType === "image/png") {
    // 89 50 4E 47 0D 0A 1A 0A
    return (
      header.length >= 8 &&
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47 &&
      header[4] === 0x0d &&
      header[5] === 0x0a &&
      header[6] === 0x1a &&
      header[7] === 0x0a
    );
  }

  return false;
}

export function parseContentRangeTotalBytes(
  headerValue: string | null
): number | null {
  if (!headerValue) return null;
  const match = /^bytes\s+\d+-\d+\/(\d+)$/i.exec(headerValue.trim());
  if (!match) return null;
  const total = Number(match[1]);
  return Number.isSafeInteger(total) && total >= 0 ? total : null;
}

export async function hashAndCountStream(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number = MAX_DOCUMENT_BYTES
): Promise<{ sha256: string; totalBytes: number }> {
  const hash = createHash("sha256");
  const reader = stream.getReader();
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel("File exceeds maximum allowed size");
        throw new Error("FILE_SIZE_LIMIT_EXCEEDED");
      }

      hash.update(value);
    }
  } finally {
    reader.releaseLock();
  }

  return {
    sha256: hash.digest("hex"),
    totalBytes,
  };
}
