import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export class VaultConfigError extends Error {
  constructor(message = "Cofre de credenciais nao configurado no ambiente.") {
    super(message);
    this.name = "VaultConfigError";
  }
}

const KEY_VERSION = 1;

function loadVaultKey(): Buffer {
  const raw = process.env.CLIENT_VAULT_KEY?.trim();
  if (!raw || !/^[0-9a-fA-F]{64}$/.test(raw)) {
    throw new VaultConfigError(
      "CLIENT_VAULT_KEY ausente ou invalida (exige 64 caracteres hex / 32 bytes)."
    );
  }
  return Buffer.from(raw, "hex");
}

function buildAad(clienteId: string, keyVersion: number): Buffer {
  return Buffer.from(`${clienteId}:v${keyVersion}`, "utf8");
}

export function encryptClientSecret(
  clienteId: string,
  plaintext: string
): {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion: number;
} {
  const key = loadVaultKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(buildAad(clienteId, KEY_VERSION));

  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    keyVersion: KEY_VERSION,
  };
}

export function decryptClientSecret(
  clienteId: string,
  payload: {
    ciphertext: string;
    iv: string;
    authTag: string;
    keyVersion: number;
  }
): string {
  const key = loadVaultKey();
  const iv = Buffer.from(payload.iv, "base64");
  const authTag = Buffer.from(payload.authTag, "base64");
  const ciphertext = Buffer.from(payload.ciphertext, "base64");

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(buildAad(clienteId, payload.keyVersion));
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}
