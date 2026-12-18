import { getSaoPauloDateIso } from "@/shared/dates";

export const BENEFICIOS_CONCRETOS = [
  { value: "B87_bpc_deficiencia", label: "BPC 87 (Deficiencia)", shortLabel: "BPC 87" },
  { value: "B88_bpc_idoso", label: "BPC 88 (Idoso 65+)", shortLabel: "BPC 88" },
  { value: "B31_auxilio_incapacidade", label: "Auxilio-Doenca (B31)", shortLabel: "Aux. Doenca" },
  { value: "B32_aposentadoria_incapacidade", label: "Apos. Incapacidade (B32)", shortLabel: "Apos. Incap." },
  { value: "B41_aposentadoria_idade", label: "Aposentadoria por Idade (B41)", shortLabel: "Apos. Idade" },
  { value: "B42_aposentadoria_tempo", label: "Aposentadoria por Tempo (B42)", shortLabel: "Apos. Tempo" },
  { value: "B46_aposentadoria_especial", label: "Aposentadoria Especial (B46)", shortLabel: "Apos. Especial" },
  { value: "B21_pensao_morte", label: "Pensao por Morte (B21)", shortLabel: "Pensao Morte" },
  { value: "B91_auxilio_acidente", label: "Auxilio-Acidente (B91)", shortLabel: "Aux. Acidente" },
  { value: "revisao", label: "Revisao de Beneficio", shortLabel: "Revisao" },
  { value: "planejamento", label: "Planejamento Previdenciario", shortLabel: "Planejamento" },
  { value: "outro", label: "Outro Beneficio", shortLabel: "Outro" },
] as const;

export type BeneficioConcreto = (typeof BENEFICIOS_CONCRETOS)[number]["value"];

export const BENEFICIO_CONCRETO_VALUES = BENEFICIOS_CONCRETOS.map(
  (item) => item.value
) as [BeneficioConcreto, ...BeneficioConcreto[]];

export const BENEFICIOS_PREVIDENCIARIOS = [
  {
    value: "avaliar",
    label: "Avaliar tipo de beneficio",
    shortLabel: "Avaliar",
  },
  ...BENEFICIOS_CONCRETOS,
] as const;

export type BeneficioPrevidenciario =
  (typeof BENEFICIOS_PREVIDENCIARIOS)[number]["value"];

export const BENEFICIO_VALUES = BENEFICIOS_PREVIDENCIARIOS.map(
  (item) => item.value
) as [BeneficioPrevidenciario, ...BeneficioPrevidenciario[]];

export const MESAS_ATENDIMENTO = [
  { value: "consultor", label: "Comercial", shortLabel: "Comercial" },
  {
    value: "administradora_principal",
    label: "Administradora Principal",
    shortLabel: "Adm. Principal",
  },
  {
    value: "consultor_juridico",
    label: "Consultor Juridico",
    shortLabel: "Juridico",
  },
] as const;

export type MesaAtendimento = (typeof MESAS_ATENDIMENTO)[number]["value"];

export const MESA_VALUES = MESAS_ATENDIMENTO.map((m) => m.value) as [
  MesaAtendimento,
  ...MesaAtendimento[],
];

export const TAGS_ATENDIMENTO = [
  { value: "atendimento", label: "Atendimento" },
  { value: "pagamento", label: "Pagamento" },
  { value: "acerto_financeiro", label: "Acerto Financeiro" },
  { value: "exigencia_inss", label: "Exigencia INSS" },
  { value: "documento", label: "Documento" },
  { value: "geral", label: "Geral" },
] as const;

export type TagAtendimento = (typeof TAGS_ATENDIMENTO)[number]["value"];

export const TAG_ATENDIMENTO_VALUES = TAGS_ATENDIMENTO.map((t) => t.value) as [
  TagAtendimento,
  ...TagAtendimento[],
];

export const CADUNICO_STATUS_VALUES = [
  "nao_informado",
  "nao_possui",
  "possui",
  "possui_sem_data",
] as const;

export type CadUnicoStatus = (typeof CADUNICO_STATUS_VALUES)[number];

export const TELEFONE_TIPO_VALUES = ["titular", "acompanhante"] as const;
export type TelefoneTipo = (typeof TELEFONE_TIPO_VALUES)[number];

export const PRIORIDADES_FILA = [
  {
    value: "pagamento_banco",
    label: "Pagamento em Banco",
    shortLabel: "Pagamento em Banco",
    nivel: "urgente",
  },
  {
    value: "fragilidade_saude",
    label: "Fragilidade de Saúde",
    shortLabel: "Fragilidade de Saúde",
    nivel: "urgente",
  },
  {
    value: "extrema_necessidade",
    label: "Extrema Necessidade",
    shortLabel: "Extrema Necessidade",
    nivel: "urgente",
  },
  {
    value: "preferencial_60_mais",
    label: "60+ Preferencial",
    shortLabel: "60+ Preferencial",
    nivel: "preferencial",
  },
  {
    value: "acompanhamento_prioritario",
    label: "Acompanhamento Prioritário",
    shortLabel: "Acompanhamento Prioritário",
    nivel: "manejo",
  },
] as const;

export type PrioridadeFila = (typeof PRIORIDADES_FILA)[number]["value"];
export const PRIORIDADE_FILA_VALUES = PRIORIDADES_FILA.map((p) => p.value) as [
  PrioridadeFila,
  ...PrioridadeFila[],
];

export const ETAPAS_DESFECHO = [
  {
    value: "triagem_orientacao",
    label: "Triagem / Orientação Inicial",
    shortLabel: "Triagem",
    tone: "neutral" as const,
  },
  {
    value: "analise_cnis_meuinss",
    label: "Parou na Análise (CNIS / Meu INSS)",
    shortLabel: "Análise CNIS / Meu INSS",
    tone: "brand" as const,
  },
  {
    value: "pendente_documentacao",
    label: "Pendente de Documentação",
    shortLabel: "Pendente Documentação",
    tone: "warning" as const,
  },
  {
    value: "aguardando_retorno",
    label: "Atendido — Aguardando Retorno",
    shortLabel: "Aguardando Retorno",
    tone: "neutral" as const,
  },
  {
    value: "encaminhado_pagamento_banco",
    label: "Encaminhado para Pagamento em Banco",
    shortLabel: "Pagamento em Banco",
    tone: "warning" as const,
  },
  {
    value: "contrato_fechado",
    label: "Contrato Fechado",
    shortLabel: "Contrato Fechado",
    tone: "success" as const,
  },
  {
    value: "sem_perfil_nao_fechou",
    label: "Sem Perfil / Não Fechou",
    shortLabel: "Sem Perfil / Não Fechou",
    tone: "danger" as const,
  },
] as const;

export type EtapaDesfecho = (typeof ETAPAS_DESFECHO)[number]["value"];
export const ETAPA_DESFECHO_VALUES = ETAPAS_DESFECHO.map((e) => e.value) as [
  EtapaDesfecho,
  ...EtapaDesfecho[],
];

export const GOVBR_SITUACOES = [
  { value: "nao_informado", label: "Não informado ainda" },
  { value: "senha_informada", label: "Senha cadastrada" },
  { value: "precisa_recuperar", label: "Precisa recuperar acesso" },
  { value: "nao_possui", label: "Não possui conta Gov.br" },
] as const;

export type GovBrSituacao = (typeof GOVBR_SITUACOES)[number]["value"];
export const GOVBR_SITUACAO_VALUES = GOVBR_SITUACOES.map((s) => s.value) as [
  GovBrSituacao,
  ...GovBrSituacao[],
];

export const REPRESENTANTE_TIPOS = [
  { value: "representante_legal", label: "Representante Legal" },
  { value: "curador", label: "Curador" },
] as const;

export type RepresentanteTipo = (typeof REPRESENTANTE_TIPOS)[number]["value"];
export const REPRESENTANTE_TIPO_VALUES = REPRESENTANTE_TIPOS.map(
  (r) => r.value
) as [RepresentanteTipo, ...RepresentanteTipo[]];

export function getPrioridadeLabel(value: string): string {
  return PRIORIDADES_FILA.find((p) => p.value === value)?.label ?? value;
}

export function getPrioridadeNivel(
  prioridades: readonly string[] | null | undefined
): "urgente" | "preferencial" | "normal" {
  if (!prioridades || prioridades.length === 0) return "normal";
  for (const p of prioridades) {
    const found = PRIORIDADES_FILA.find((item) => item.value === p);
    if (found?.nivel === "urgente") return "urgente";
  }
  for (const p of prioridades) {
    const found = PRIORIDADES_FILA.find((item) => item.value === p);
    if (found?.nivel === "preferencial" || found?.nivel === "manejo") {
      return "preferencial";
    }
  }
  return "normal";
}

export function getPrioridadeSortRank(
  prioridades: readonly string[] | null | undefined
): number {
  const nivel = getPrioridadeNivel(prioridades);
  if (nivel === "urgente") return 0;
  if (nivel === "preferencial") return 1;
  return 2;
}

export function getEtapaDesfechoMeta(value: string | null | undefined) {
  if (!value) return null;
  return ETAPAS_DESFECHO.find((e) => e.value === value) ?? null;
}

export function getGovBrSituacaoLabel(value: string | null | undefined): string {
  if (!value) return "Não informado ainda";
  return GOVBR_SITUACOES.find((s) => s.value === value)?.label ?? value;
}

export function getRepresentanteTipoLabel(
  value: string | null | undefined
): string {
  if (!value) return "Representante";
  return REPRESENTANTE_TIPOS.find((r) => r.value === value)?.label ?? value;
}

export function buildWhatsAppUrl(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return null;
  const withCountry =
    digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  return `https://wa.me/${withCountry}`;
}

export interface TelefoneAdicional {
  numero: string;
  tipo: TelefoneTipo;
  nome?: string | null;
  vinculo?: string | null;
}

export function formatPhoneInput(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length === 0) return "";
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
}

export const CID10_REGEX = /^[A-Z][0-9]{2}(\.[0-9A-Z]{1,2})?$/;

export function normalizeUpperName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleUpperCase("pt-BR");
}

export function formatCpfInput(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  }
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9, 11)}`;
}

export function normalizeCid10(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

export function isValidCid10(value: string): boolean {
  return CID10_REGEX.test(normalizeCid10(value));
}

export function parseCidsList(raw: string): string[] {
  if (!raw.trim()) return [];
  const items = raw
    .split(/[,;\n\s]+/)
    .map(normalizeCid10)
    .filter(Boolean);
  return Array.from(new Set(items));
}

export function calculateAgeFromIsoDate(
  birthIso: string | null | undefined,
  referenceIso = getSaoPauloDateIso(0)
): number | null {
  if (!birthIso || !/^\d{4}-\d{2}-\d{2}$/.test(birthIso)) {
    return null;
  }
  const [by, bm, bd] = birthIso.split("-").map(Number);
  const [ry, rm, rd] = referenceIso.split("-").map(Number);
  if (!by || !bm || !bd || !ry || !rm || !rd) {
    return null;
  }
  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) {
    age -= 1;
  }
  return age >= 0 && age <= 130 ? age : null;
}

export interface BeneficioSugestao {
  beneficio: BeneficioPrevidenciario;
  titulo: string;
  motivo: string;
}

/**
 * Sugestoes nao vinculantes com base na idade (para apoio visual rapido na recepcao).
 * Nunca trava a escolha manual do colaborador.
 */
export function suggestBeneficiosByBirthDate(
  birthIso: string | null | undefined,
  referenceIso = getSaoPauloDateIso(0)
): { idade: number | null; sugestoes: BeneficioSugestao[] } {
  const idade = calculateAgeFromIsoDate(birthIso, referenceIso);
  if (idade === null) {
    return { idade: null, sugestoes: [] };
  }

  const sugestoes: BeneficioSugestao[] = [];

  if (idade >= 65) {
    sugestoes.push(
      {
        beneficio: "B88_bpc_idoso",
        titulo: "BPC 88 (Idoso 65+)",
        motivo: `Cliente com ${idade} anos (criterio etario 65+)`,
      },
      {
        beneficio: "B41_aposentadoria_idade",
        titulo: "Aposentadoria por Idade",
        motivo: "Elegivel a avaliacao por idade urbana/rural",
      }
    );
  } else if (idade >= 60) {
    sugestoes.push(
      {
        beneficio: "B41_aposentadoria_idade",
        titulo: "Aposentadoria por Idade",
        motivo: `Cliente com ${idade} anos (verificar idade rural/urbana)`,
      },
      {
        beneficio: "B31_auxilio_incapacidade",
        titulo: "Auxilio-Doenca (B31)",
        motivo: "Se houver incapacidade temporaria",
      },
      {
        beneficio: "B87_bpc_deficiencia",
        titulo: "BPC 87 (Deficiencia)",
        motivo: "Se houver impedimento de longo prazo + baixa renda",
      }
    );
  } else {
    sugestoes.push(
      {
        beneficio: "B87_bpc_deficiencia",
        titulo: "BPC 87 (Deficiencia)",
        motivo: "Para impedimento de longo prazo (qualquer idade)",
      },
      {
        beneficio: "B31_auxilio_incapacidade",
        titulo: "Auxilio-Doenca (B31)",
        motivo: "Para incapacidade laboral temporaria",
      }
    );
  }

  return { idade, sugestoes };
}

export function isCadUnicoDesatualizado(
  status: CadUnicoStatus,
  ultimaAtualizacaoIso: string | null | undefined,
  referenceIso = getSaoPauloDateIso(0)
): boolean {
  if (status !== "possui" || !ultimaAtualizacaoIso) {
    return false;
  }
  const [uy, um, ud] = ultimaAtualizacaoIso.split("-").map(Number);
  const [ry, rm, rd] = referenceIso.split("-").map(Number);
  if (!uy || !um || !ud || !ry || !rm || !rd) {
    return false;
  }
  const monthsDiff = (ry - uy) * 12 + (rm - um) - (rd < ud ? 1 : 0);
  return monthsDiff >= 24;
}

export function getBeneficioLabel(value: string | null | undefined): string {
  if (!value) return "Nao definido";
  const found = BENEFICIOS_PREVIDENCIARIOS.find((item) => item.value === value);
  return found?.label ?? value;
}

export function getBeneficioShortLabel(value: string | null | undefined): string {
  if (!value) return "Sem beneficio";
  const found = BENEFICIOS_PREVIDENCIARIOS.find((item) => item.value === value);
  return found?.shortLabel ?? value;
}

export function getMesaLabel(value: string): string {
  const found = MESAS_ATENDIMENTO.find((item) => item.value === value);
  return found?.label ?? value;
}

export function getTagAtendimentoLabel(value: string): string {
  const found = TAGS_ATENDIMENTO.find((item) => item.value === value);
  return found?.label ?? value;
}

export function formatDurationMs(ms: number): string {
  const safeSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}
