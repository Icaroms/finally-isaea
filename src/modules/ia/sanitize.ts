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

const NAME_STOPWORDS = new Set(["da", "de", "do", "das", "dos", "e"]);

function tokenizeNormalizedName(name: string | null | undefined): string[] {
  if (!name) return [];
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !NAME_STOPWORDS.has(token));
}

export type TitularidadeStatus =
  | "compativel"
  | "familiar_ou_representante"
  | "divergente"
  | "nao_identificado";

export function reconcileTitularidadeStatus(params: {
  clienteNome: string;
  acompanhanteNome?: string | null;
  titularIdentificado: string | null | undefined;
  modelStatus: TitularidadeStatus;
  categoriaChecklist?: string;
}): TitularidadeStatus {
  const docTokens = tokenizeNormalizedName(params.titularIdentificado);
  if (docTokens.length === 0) {
    return params.modelStatus === "divergente"
      ? "divergente"
      : params.modelStatus === "familiar_ou_representante"
        ? "familiar_ou_representante"
        : "nao_identificado";
  }

  // Se o modelo identificou vinculo de representante/familiar (pai, mae, conjuge, responsavel),
  // preserva como complemento legitimo — exceto se for laudo medico sem qualquer vinculo obvio.
  if (params.modelStatus === "familiar_ou_representante") {
    return "familiar_ou_representante";
  }

  // Se o nome no documento coincide com o acompanhante/representante cadastrado na ficha do cliente
  const acompTokens = tokenizeNormalizedName(params.acompanhanteNome);
  if (acompTokens.length >= 2) {
    const acompSet = new Set(acompTokens);
    const acompMatches = docTokens.filter((t) => acompSet.has(t));
    if (acompMatches.length >= 2) {
      return "familiar_ou_representante";
    }
  }

  const clientTokens = tokenizeNormalizedName(params.clienteNome);
  if (clientTokens.length === 0) {
    return params.modelStatus;
  }

  const clientSet = new Set(clientTokens);
  const matchingTokens = docTokens.filter((t) => clientSet.has(t));

  // Sobrenomes do cliente (exclui primeiro nome) para detectar parentesco em docs pessoais/grupo familiar
  const clientSurnames = new Set(clientTokens.slice(1));
  const surnameMatches = docTokens.slice(1).filter((t) => clientSurnames.has(t));
  const isDocPessoalOuFamiliar =
    params.categoriaChecklist === "grupo_familiar" ||
    params.categoriaChecklist === "rg" ||
    params.categoriaChecklist === "cpf" ||
    params.categoriaChecklist === "certidao_civil" ||
    params.categoriaChecklist === "comprovante_residencia";

  if (
    isDocPessoalOuFamiliar &&
    docTokens.length >= 2 &&
    docTokens[0] !== clientTokens[0] &&
    surnameMatches.length >= 1
  ) {
    return "familiar_ou_representante";
  }

  // Se o documento traz um nome completo (>= 2 palavras) e NENHUMA palavra
  // coincide com o nome do titular da pasta nem do acompanhante, forca divergencia.
  if (docTokens.length >= 2 && matchingTokens.length === 0) {
    return "divergente";
  }

  // Se o primeiro nome diverge e menos da metade dos tokens coincide, tambem e divergente.
  if (
    docTokens.length >= 2 &&
    docTokens[0] !== clientTokens[0] &&
    matchingTokens.length < Math.ceil(Math.min(docTokens.length, clientTokens.length) / 2)
  ) {
    return "divergente";
  }

  return params.modelStatus;
}
