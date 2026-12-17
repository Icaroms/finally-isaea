const CPF_REGEX = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const GOV_PASSWORD_REGEX =
  /(senha\s*(?:do\s*|da\s*)?(?:gov(?:\.br)?|meu\s*inss)?\s*[:=-]\s*)(\S+)/gi;
const CID10_REGEX = /^[A-Z]\d{2}(?:\.\d{1,2})?$/;

export function maskCpfInText(text: string): string {
  return text.replace(CPF_REGEX, "[CPF_OCULTADO]");
}

export function maskPossibleSecrets(text: string): string {
  return text.replace(GOV_PASSWORD_REGEX, "$1[OCULTADA]");
}

export function sanitizeTextForModel(
  text: string | null | undefined,
  maxLength = 1500
): string {
  if (!text) return "";
  const cleaned = maskPossibleSecrets(maskCpfInText(text))
    .replace(/\r\n/g, "\n")
    .trim();
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, maxLength)}...`;
}

export function normalizeCidCode(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const cleaned = raw
    .toUpperCase()
    .replace(/^CID[\s:-]*/i, "")
    .replace(/\s+/g, "")
    .trim();
  if (!CID10_REGEX.test(cleaned)) return null;
  return cleaned;
}

export function normalizeCidList(
  list: Array<string | null | undefined>,
  excludePrincipal?: string | null
): string[] {
  const seen = new Set<string>();
  const principalNorm = normalizeCidCode(excludePrincipal);
  if (principalNorm) {
    seen.add(principalNorm);
  }
  const result: string[] = [];
  for (const item of list) {
    const norm = normalizeCidCode(item);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      result.push(norm);
    }
  }
  return result;
}
