import { describe, expect, it } from "vitest";
import { MAX_DOCUMENT_BYTES } from "@/infra/storage/magic-bytes";
import { createChatSchema } from "@/modules/chat/schemas";
import {
  documentAccessSchema,
  sanitizeFilename,
  uploadInitSchema,
} from "@/modules/documentos/schemas";

const CLIENTE_ID = "11111111-1111-4111-8111-111111111111";
const CASO_ID = "22222222-2222-4222-8222-222222222222";
const VALID_HASH = "a".repeat(64);

describe("Schemas de timeline interna e documentos", () => {
  it("sanitiza nomes de arquivo removendo diretorios e caracteres de controle", () => {
    expect(sanitizeFilename("C:\\fakepath\\cnis\x00_teste.pdf")).toBe(
      "cnis_teste.pdf"
    );
    expect(sanitizeFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFilename("   ")).toBe("");
  });

  it("valida uploadInitSchema com formatos permitidos e rejeita formatos/tamanhos invalidos", () => {
    const ok = uploadInitSchema.safeParse({
      caso_id: CASO_ID,
      cliente_id: CLIENTE_ID,
      nome_original: "laudo_medico.pdf",
      categoria_documento: "laudo_medico",
      mime_type: "application/pdf",
      tamanho_bytes: 1024,
      sha256_hash: VALID_HASH.toUpperCase(),
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.sha256_hash).toBe(VALID_HASH);
    }

    const exe = uploadInitSchema.safeParse({
      caso_id: CASO_ID,
      nome_original: "script.html",
      categoria_documento: "outro",
      mime_type: "text/html",
      tamanho_bytes: 100,
      sha256_hash: VALID_HASH,
    });
    expect(exe.success).toBe(false);

    const tooBig = uploadInitSchema.safeParse({
      cliente_id: CLIENTE_ID,
      nome_original: "grande.pdf",
      categoria_documento: "processo_administrativo",
      mime_type: "application/pdf",
      tamanho_bytes: MAX_DOCUMENT_BYTES + 1,
      sha256_hash: VALID_HASH,
    });
    expect(tooBig.success).toBe(false);

    const missingParent = uploadInitSchema.safeParse({
      nome_original: "doc.png",
      categoria_documento: "identificacao",
      mime_type: "image/png",
      tamanho_bytes: 100,
      sha256_hash: VALID_HASH,
    });
    expect(missingParent.success).toBe(false);
  });

  it("valida schemas de chat e acesso a documentos", () => {
    expect(
      createChatSchema.safeParse({
        mensagem: "Exigencia cumprida no Meu INSS.",
        tipo_evento: "andamento_inss",
        fixada: true,
      }).success
    ).toBe(true);

    expect(createChatSchema.safeParse({ mensagem: "   " }).success).toBe(false);

    expect(
      documentAccessSchema.safeParse({ finalidade: "renovacao_leitura" }).success
    ).toBe(true);
    expect(
      documentAccessSchema.safeParse({ finalidade: "invalido" }).success
    ).toBe(false);
  });
});
