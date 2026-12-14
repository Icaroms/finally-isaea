import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  decryptClientSecret,
  encryptClientSecret,
  VaultConfigError,
} from "@/infra/vault";

describe("Cofre AES-256-GCM (CLIENT_VAULT_KEY)", () => {
  const originalKey = process.env.CLIENT_VAULT_KEY;

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.CLIENT_VAULT_KEY;
    } else {
      process.env.CLIENT_VAULT_KEY = originalKey;
    }
  });

  it("falha fechado (VaultConfigError) quando CLIENT_VAULT_KEY esta ausente ou invalida", () => {
    delete process.env.CLIENT_VAULT_KEY;
    expect(() =>
      encryptClientSecret("00000000-0000-4000-8000-000000000001", "SenhaGov@123")
    ).toThrow(VaultConfigError);

    process.env.CLIENT_VAULT_KEY = "chave-curta-invalida";
    expect(() =>
      encryptClientSecret("00000000-0000-4000-8000-000000000001", "SenhaGov@123")
    ).toThrow(VaultConfigError);
  });

  it("cifra, decifra corretamente e bloqueia troca de ciphertext entre clientes via AAD", () => {
    process.env.CLIENT_VAULT_KEY = randomBytes(32).toString("hex");
    const clienteA = "00000000-0000-4000-8000-000000000001";
    const clienteB = "00000000-0000-4000-8000-000000000002";

    const enc = encryptClientSecret(clienteA, "GovBr#2026");
    expect(enc.ciphertext).not.toContain("GovBr");
    expect(decryptClientSecret(clienteA, enc)).toBe("GovBr#2026");

    // AAD vinculado ao clienteId impede decifrar usando outro clienteId
    expect(() => decryptClientSecret(clienteB, enc)).toThrow();
  });
});
