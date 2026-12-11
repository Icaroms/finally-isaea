import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  hasValidMagicBytes,
  hashAndCountStream,
  mimeTypeToExtension,
  parseContentRangeTotalBytes,
} from "@/infra/storage/magic-bytes";

describe("Storage magic bytes and streaming hash validation", () => {
  it("valida assinaturas reais de PDF, JPEG e PNG", () => {
    expect(
      hasValidMagicBytes(
        new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]),
        "application/pdf"
      )
    ).toBe(true);

    expect(
      hasValidMagicBytes(
        new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
        "image/jpeg"
      )
    ).toBe(true);

    expect(
      hasValidMagicBytes(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        "image/png"
      )
    ).toBe(true);
  });

  it("rejeita HTML, TXT ou executavel disfarçados como PDF ou imagem", () => {
    const htmlBytes = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    const mzExe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]);

    expect(hasValidMagicBytes(htmlBytes, "application/pdf")).toBe(false);
    expect(hasValidMagicBytes(mzExe, "application/pdf")).toBe(false);
    expect(hasValidMagicBytes(mzExe, "image/jpeg")).toBe(false);
    expect(hasValidMagicBytes(mzExe, "image/png")).toBe(false);
  });

  it("mapeia MIME type para extensao padronizada e extrai tamanho de Content-Range", () => {
    expect(mimeTypeToExtension("application/pdf")).toBe("pdf");
    expect(mimeTypeToExtension("image/jpeg")).toBe("jpg");
    expect(mimeTypeToExtension("image/png")).toBe("png");
    expect(parseContentRangeTotalBytes("bytes 0-15/524288")).toBe(524288);
    expect(parseContentRangeTotalBytes("invalid")).toBeNull();
  });

  it("calcula SHA-256 em streaming chunk-a-chunk e aborta se exceder limite", async () => {
    const chunkA = new TextEncoder().encode("%PDF-1.7 ");
    const chunkB = new TextEncoder().encode("conteudo previdenciario");
    const combined = new Uint8Array(chunkA.length + chunkB.length);
    combined.set(chunkA, 0);
    combined.set(chunkB, chunkA.length);
    const expectedSha = createHash("sha256").update(combined).digest("hex");

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunkA);
        controller.enqueue(chunkB);
        controller.close();
      },
    });

    const result = await hashAndCountStream(stream, 1024);
    expect(result.totalBytes).toBe(combined.byteLength);
    expect(result.sha256).toBe(expectedSha);

    const oversizedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(64));
        controller.close();
      },
    });

    await expect(hashAndCountStream(oversizedStream, 32)).rejects.toThrow(
      "FILE_SIZE_LIMIT_EXCEEDED"
    );
  });
});
