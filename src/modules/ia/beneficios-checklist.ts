import type {
  AnaliseDocumentoOutput,
  DocumentoSlotKey,
} from "@/modules/ia/schemas";

export const BENEFICIO_CHECKLIST_KEYS = [
  "bpc_87",
  "bpc_88",
  "incapacidade",
  "salario_maternidade_urbano",
  "salario_maternidade_rural",
  "aposentadoria_programada",
] as const;

export type BeneficioChecklistKey = (typeof BENEFICIO_CHECKLIST_KEYS)[number];

export interface ChecklistSlotDefinition {
  ordem: number;
  key: DocumentoSlotKey;
  label: string;
  fileSlug: string;
  obrigatorio: boolean;
  nota?: string;
}

export interface BeneficioChecklistTemplate {
  key: BeneficioChecklistKey;
  titulo: string;
  zipSuffix: string;
  slots: ChecklistSlotDefinition[];
}

export const BENEFICIO_CHECKLISTS: Record<
  BeneficioChecklistKey,
  BeneficioChecklistTemplate
> = {
  bpc_87: {
    key: "bpc_87",
    titulo: "BPC 87 — Benefício Assistencial à Pessoa com Deficiência",
    zipSuffix: "BPC87",
    slots: [
      { ordem: 1, key: "rg", label: "RG / CIN", fileSlug: "RG", obrigatorio: true },
      { ordem: 2, key: "cpf", label: "CPF", fileSlug: "CPF", obrigatorio: true },
      { ordem: 3, key: "comprovante_residencia", label: "Comprovante de Residência", fileSlug: "COMPROVANTE_RESIDENCIA", obrigatorio: true },
      { ordem: 4, key: "procuracao", label: "Procuração", fileSlug: "PROCURACAO", obrigatorio: true },
      { ordem: 5, key: "ctps", label: "CTPS", fileSlug: "CTPS", obrigatorio: false },
      { ordem: 6, key: "certidao_civil", label: "Certidão de Nascimento / Casamento / Averbação", fileSlug: "CERTIDAO", obrigatorio: false },
      { ordem: 7, key: "cadunico", label: "CadÚnico", fileSlug: "CADUNICO", obrigatorio: true },
      { ordem: 8, key: "grupo_familiar", label: "Grupo Familiar (RG/CPF ou Certidão de Nascimento)", fileSlug: "GRUPO_FAMILIAR", obrigatorio: true },
      { ordem: 9, key: "documento_medico", label: "Documentos Médicos (Laudo / Exame / Receituário)", fileSlug: "DOCUMENTOS_MEDICOS", obrigatorio: true },
    ],
  },
  bpc_88: {
    key: "bpc_88",
    titulo: "BPC 88 — Benefício Assistencial ao Idoso",
    zipSuffix: "BPC88",
    slots: [
      { ordem: 1, key: "rg", label: "RG / CIN", fileSlug: "RG", obrigatorio: true },
      { ordem: 2, key: "cpf", label: "CPF", fileSlug: "CPF", obrigatorio: true },
      { ordem: 3, key: "comprovante_residencia", label: "Comprovante de Residência", fileSlug: "COMPROVANTE_RESIDENCIA", obrigatorio: true },
      { ordem: 4, key: "procuracao", label: "Procuração", fileSlug: "PROCURACAO", obrigatorio: true },
      { ordem: 5, key: "ctps", label: "CTPS", fileSlug: "CTPS", obrigatorio: false },
      { ordem: 6, key: "certidao_civil", label: "Certidão de Nascimento / Casamento / Averbação", fileSlug: "CERTIDAO", obrigatorio: false },
      { ordem: 7, key: "cadunico", label: "CadÚnico", fileSlug: "CADUNICO", obrigatorio: true },
      { ordem: 8, key: "grupo_familiar", label: "Grupo Familiar (RG/CPF ou Certidão de Nascimento)", fileSlug: "GRUPO_FAMILIAR", obrigatorio: true },
    ],
  },
  incapacidade: {
    key: "incapacidade",
    titulo: "Benefício por Incapacidade Temporária ou Permanente (Aux. Doença / Invalidez)",
    zipSuffix: "AUXDOENCA",
    slots: [
      { ordem: 1, key: "rg", label: "RG / CIN", fileSlug: "RG", obrigatorio: true },
      { ordem: 2, key: "cpf", label: "CPF", fileSlug: "CPF", obrigatorio: true },
      { ordem: 3, key: "comprovante_residencia", label: "Comprovante de Residência", fileSlug: "COMPROVANTE_RESIDENCIA", obrigatorio: true },
      { ordem: 4, key: "procuracao", label: "Procuração", fileSlug: "PROCURACAO", obrigatorio: true },
      { ordem: 5, key: "ctps", label: "CTPS", fileSlug: "CTPS", obrigatorio: true },
      { ordem: 6, key: "gps", label: "GPS (Guia da Previdência Social)", fileSlug: "GPS", obrigatorio: true },
      { ordem: 7, key: "certidao_civil", label: "Certidão de Nascimento / Casamento / Averbação", fileSlug: "CERTIDAO", obrigatorio: false },
      { ordem: 8, key: "documento_medico", label: "Documentos Médicos (Laudo / Exame / Receituário)", fileSlug: "DOCUMENTOS_MEDICOS", obrigatorio: true },
      { ordem: 9, key: "dut", label: "DUT (Data do Último Dia Trabalhado)", fileSlug: "DUT", obrigatorio: false },
      { ordem: 10, key: "cat", label: "CAT (Comunicação de Acidente de Trabalho)", fileSlug: "CAT", obrigatorio: false },
      { ordem: 11, key: "ppp", label: "PPP (Perfil Profissiográfico Previdenciário)", fileSlug: "PPP", obrigatorio: false },
      { ordem: 12, key: "ltcat", label: "LTCAT (Laudo Técnico das Condições do Ambiente de Trabalho)", fileSlug: "LTCAT", obrigatorio: false },
    ],
  },
  salario_maternidade_urbano: {
    key: "salario_maternidade_urbano",
    titulo: "Salário Maternidade Urbano",
    zipSuffix: "MATERNIDADE_URBANO",
    slots: [
      { ordem: 1, key: "rg", label: "RG / CIN", fileSlug: "RG", obrigatorio: true },
      { ordem: 2, key: "cpf", label: "CPF", fileSlug: "CPF", obrigatorio: true },
      { ordem: 3, key: "comprovante_residencia", label: "Comprovante de Residência", fileSlug: "COMPROVANTE_RESIDENCIA", obrigatorio: true },
      { ordem: 4, key: "procuracao", label: "Procuração", fileSlug: "PROCURACAO", obrigatorio: true },
      { ordem: 5, key: "ctps", label: "CTPS (Todas)", fileSlug: "CTPS", obrigatorio: true },
      { ordem: 6, key: "gps", label: "GPS (Guia da Previdência Social)", fileSlug: "GPS", obrigatorio: true },
      { ordem: 7, key: "certidao_civil", label: "Certidão de Nascimento da Criança / Casamento", fileSlug: "CERTIDAO", obrigatorio: false },
    ],
  },
  salario_maternidade_rural: {
    key: "salario_maternidade_rural",
    titulo: "Salário Maternidade Rural",
    zipSuffix: "MATERNIDADE_RURAL",
    slots: [
      { ordem: 1, key: "rg", label: "RG / CIN", fileSlug: "RG", obrigatorio: true },
      { ordem: 2, key: "cpf", label: "CPF", fileSlug: "CPF", obrigatorio: true },
      { ordem: 3, key: "comprovante_residencia", label: "Comprovante de Residência", fileSlug: "COMPROVANTE_RESIDENCIA", obrigatorio: true },
      { ordem: 4, key: "procuracao", label: "Procuração", fileSlug: "PROCURACAO", obrigatorio: true },
      { ordem: 5, key: "autodeclaracao_rural", label: "Autodeclaração Rural", fileSlug: "AUTODECLARACAO_RURAL", obrigatorio: true },
      { ordem: 6, key: "dap", label: "DAP (Declaração de Aptidão ao Pronaf)", fileSlug: "DAP", obrigatorio: true },
      { ordem: 7, key: "carteira_inscricao_rural", label: "Carteira de Inscrição Rural", fileSlug: "CARTEIRA_INSCRICAO_RURAL", obrigatorio: true },
      { ordem: 8, key: "documento_imovel_rural", label: "Documento de Imóvel Rural", fileSlug: "DOCUMENTO_IMOVEL_RURAL", obrigatorio: true },
      { ordem: 9, key: "documento_locatario", label: "Documento de Locatário", fileSlug: "DOCUMENTO_LOCATARIO", obrigatorio: true },
      { ordem: 10, key: "contribuicao_segurado_especial", label: "Contribuição Segurado Especial", fileSlug: "CONTRIBUICAO_SEGURADO_ESPECIAL", obrigatorio: true },
    ],
  },
  aposentadoria_programada: {
    key: "aposentadoria_programada",
    titulo: "Aposentadoria Programada",
    zipSuffix: "APOSENTADORIA",
    slots: [
      { ordem: 1, key: "rg", label: "RG / CIN", fileSlug: "RG", obrigatorio: true },
      { ordem: 2, key: "cpf", label: "CPF", fileSlug: "CPF", obrigatorio: true },
      { ordem: 3, key: "comprovante_residencia", label: "Comprovante de Residência", fileSlug: "COMPROVANTE_RESIDENCIA", obrigatorio: true },
      { ordem: 4, key: "procuracao", label: "Procuração", fileSlug: "PROCURACAO", obrigatorio: true },
      { ordem: 5, key: "ctps", label: "CTPS (Todas)", fileSlug: "CTPS", obrigatorio: true },
      { ordem: 6, key: "gps", label: "GPS (Guia da Previdência Social)", fileSlug: "GPS", obrigatorio: true },
      { ordem: 7, key: "certidao_civil", label: "Certidão de Nascimento / Casamento / Averbação", fileSlug: "CERTIDAO", obrigatorio: false },
      { ordem: 8, key: "ppp", label: "PPP", fileSlug: "PPP", obrigatorio: false },
      { ordem: 9, key: "ltcat", label: "LTCAT", fileSlug: "LTCAT", obrigatorio: false },
      { ordem: 10, key: "ctc", label: "CTC (Certidão de Tempo de Contribuição)", fileSlug: "CTC", obrigatorio: false },
      { ordem: 11, key: "cts", label: "CTS (Certidão de Tempo de Serviço)", fileSlug: "CTS", obrigatorio: false },
      { ordem: 12, key: "rais", label: "RAIS", fileSlug: "RAIS", obrigatorio: false },
      { ordem: 13, key: "extrato_analitico", label: "Extrato Analítico", fileSlug: "EXTRATO_ANALITICO", obrigatorio: false },
      { ordem: 14, key: "dap", label: "DAP (Rural)", fileSlug: "DAP", obrigatorio: false },
      { ordem: 15, key: "carteira_inscricao_rural", label: "Carteira de Inscrição Rural", fileSlug: "CARTEIRA_INSCRICAO_RURAL", obrigatorio: false },
      { ordem: 16, key: "documento_imovel_rural", label: "Documento de Imóvel Rural", fileSlug: "DOCUMENTO_IMOVEL_RURAL", obrigatorio: false },
      { ordem: 17, key: "documento_locatario", label: "Documento de Locatário", fileSlug: "DOCUMENTO_LOCATARIO", obrigatorio: false },
      { ordem: 18, key: "contribuicao_segurado_especial", label: "Contribuição Segurado Especial", fileSlug: "CONTRIBUICAO_SEGURADO_ESPECIAL", obrigatorio: false },
    ],
  },
};

export function mapClienteBeneficioToChecklist(
  beneficio: string | null | undefined
): BeneficioChecklistKey {
  switch (beneficio) {
    case "bpc_87":
      return "bpc_87";
    case "bpc_88":
      return "bpc_88";
    case "auxilio_doenca":
    case "aposentadoria_invalidez":
      return "incapacidade";
    case "salario_maternidade":
      return "salario_maternidade_urbano";
    case "aposentadoria_idade":
    case "aposentadoria_tempo":
    case "aposentadoria_rural":
      return "aposentadoria_programada";
    default:
      return "bpc_87";
  }
}

export interface DocumentoParaAuditoria {
  id: string;
  nome_original: string;
  analise: AnaliseDocumentoOutput | null;
}

export interface AlertaAuditoriaPasta {
  severidade: "critico" | "atencao" | "info";
  titulo: string;
  detalhe: string;
}

export interface SlotAuditoriaResultado {
  ordem: number;
  key: DocumentoSlotKey;
  label: string;
  fileSlug: string;
  obrigatorio: boolean;
  status: "presente" | "faltando" | "opcional_ausente";
  documentos: Array<{ id: string; nome_original: string }>;
}

export interface AuditoriaPastaResultado {
  beneficio: BeneficioChecklistKey;
  titulo: string;
  zipFilename: string;
  total_arquivos: number;
  total_analisados: number;
  total_pendentes_analise: number;
  total_divergentes: number;
  obrigatorios_presentes: number;
  obrigatorios_total: number;
  slots: SlotAuditoriaResultado[];
  divergentes: Array<{
    id: string;
    nome_original: string;
    titular_identificado: string | null;
    justificativa: string;
  }>;
  alertas: AlertaAuditoriaPasta[];
  mensagem_whatsapp_pendencias: string;
}

function parseBrDate(brDate: string | null | undefined): Date | null {
  if (!brDate) return null;
  const match = brDate.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const [, dd, mm, yyyy] = match;
  const d = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd)));
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

function daysBetween(older: Date, newer: Date): number {
  return Math.floor((newer.getTime() - older.getTime()) / (1000 * 60 * 60 * 24));
}

export function sanitizeZipBaseName(nomeCompleto: string): string {
  return (
    nomeCompleto
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || "CLIENTE"
  );
}

export function auditarPastaPorBeneficio(params: {
  clienteNome: string;
  beneficio: BeneficioChecklistKey;
  documentos: DocumentoParaAuditoria[];
  now?: Date;
}): AuditoriaPastaResultado {
  const now = params.now ?? new Date();
  const template = BENEFICIO_CHECKLISTS[params.beneficio];
  const zipFilename = `${sanitizeZipBaseName(params.clienteNome)}_${template.zipSuffix}.zip`;

  const alertas: AlertaAuditoriaPasta[] = [];
  const divergentes: AuditoriaPastaResultado["divergentes"] = [];
  const docsBySlot = new Map<
    DocumentoSlotKey,
    Array<{ id: string; nome_original: string }>
  >();

  let totalAnalisados = 0;
  let rgNaoAssina = false;
  let rgAntigoDetectado = false;
  let temProcuracaoOuContrato = false;
  let temAssinaturaARogo = false;
  let temDuasTestemunhas = false;
  let temCertidaoCivil = false;
  const nomesEncontrados = new Set<string>();
  let cadUnicoQtdGrupo: number | null = null;
  let cadUnicoEndereco: string | null = null;
  let comprovanteEndereco: string | null = null;

  for (const doc of params.documentos) {
    if (!doc.analise) continue;
    totalAnalisados++;
    const a = doc.analise;

    // 1. Titularidade divergente -> bloqueado e excluido do ZIP
    if (a.titularidade_status === "divergente") {
      divergentes.push({
        id: doc.id,
        nome_original: doc.nome_original,
        titular_identificado: a.titular_identificado,
        justificativa: a.titularidade_justificativa,
      });
      alertas.push({
        severidade: "critico",
        titulo: `Documento de outra pessoa: ${doc.nome_original}`,
        detalhe: `${a.titular_identificado ? `Titular encontrado: ${a.titular_identificado}. ` : ""}${a.titularidade_justificativa} Será excluído automaticamente do ZIP.`,
      });
      continue;
    }

    if (
      a.titular_identificado &&
      a.titularidade_status === "compativel"
    ) {
      nomesEncontrados.add(
        a.titular_identificado
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toUpperCase()
          .replace(/\s+/g, " ")
          .trim()
      );
    }

    // Mapeia slots cobertos por este documento (categoria principal, adicionais e segmentos de paginas)
    const coveredSlots = new Set<DocumentoSlotKey>([a.categoria_checklist]);
    for (const extra of a.categorias_adicionais ?? []) {
      coveredSlots.add(extra);
    }
    for (const seg of a.segmentos_paginas ?? []) {
      coveredSlots.add(seg.categoria);
    }
    // Se documento pertence a familiar/representante e veio marcado como rg/cpf/certidao,
    // tambem conta como documento de Grupo Familiar (complemento legitimo)
    if (
      a.titularidade_status === "familiar_ou_representante" &&
      (coveredSlots.has("rg") ||
        coveredSlots.has("cpf") ||
        coveredSlots.has("certidao_civil"))
    ) {
      coveredSlots.add("grupo_familiar");
    }
    // Se RG do proprio titular ja traz numero do CPF impresso, conta tambem para o slot CPF
    if (
      a.titularidade_status !== "familiar_ou_representante" &&
      a.rg_detalhes?.possui_cpf_no_documento
    ) {
      coveredSlots.add("cpf");
    }

    for (const slotKey of coveredSlots) {
      if (slotKey === "certidao_civil") temCertidaoCivil = true;
      const list = docsBySlot.get(slotKey) ?? [];
      list.push({ id: doc.id, nome_original: doc.nome_original });
      docsBySlot.set(slotKey, list);
    }

    // 2. Regras de RG (antigo vs CIN, assina vs nao assina)
    if (a.rg_detalhes) {
      const expDate = parseBrDate(a.rg_detalhes.data_expedicao);
      const anosRg = expDate ? daysBetween(expDate, now) / 365.25 : null;
      const temRecursosNovos = Boolean(a.rg_detalhes.possui_qr_code_ou_mrz);
      const isRgAntigoReal =
        !temRecursosNovos &&
        ((anosRg !== null && anosRg > 10) ||
          (a.rg_detalhes.formato === "rg_antigo" &&
            (anosRg === null || anosRg >= 6)));

      if (isRgAntigoReal) {
        rgAntigoDetectado = true;
        alertas.push({
          severidade: "atencao",
          titulo: `RG antigo identificado (${doc.nome_original})`,
          detalhe:
            anosRg !== null && anosRg > 10
              ? `Expedição em ${a.rg_detalhes.data_expedicao} (mais de 10 anos). Recomenda-se solicitar CIN/RG atualizado para evitar exigência no INSS.`
              : "Documento em modelo antigo de RG (sem QR Code/CIN). Verifique se a foto e dados estão legíveis ou oriente emissão da CIN.",
        });
      }
      if (
        a.titularidade_status !== "familiar_ou_representante" &&
        a.rg_detalhes.cliente_assina === "nao_assina"
      ) {
        rgNaoAssina = true;
      }
    }

    // 3. Regras de Procuracao / Contrato
    if (
      a.procuracao_contrato_detalhes ||
      coveredSlots.has("procuracao") ||
      coveredSlots.has("contrato")
    ) {
      temProcuracaoOuContrato = true;
      const pc = a.procuracao_contrato_detalhes;
      if (pc) {
        if (pc.assinatura_a_rogo) temAssinaturaARogo = true;
        if (pc.possui_duas_testemunhas) temDuasTestemunhas = true;
        if (pc.assinado === "nao") {
          alertas.push({
            severidade: "critico",
            titulo: `Procuração/Contrato sem assinatura (${doc.nome_original})`,
            detalhe:
              "O documento não apresenta assinatura visível do cliente ou assinatura a rogo.",
          });
        }
        if (!pc.datado) {
          alertas.push({
            severidade: "atencao",
            titulo: `Procuração/Contrato sem data (${doc.nome_original})`,
            detalhe: "Confira se a data de emissão foi preenchida antes do protocolo.",
          });
        }
      }
    }

    // 4. Regras de CadUnico
    if (a.cadunico_detalhes) {
      const cad = a.cadunico_detalhes;
      if (cad.qtd_pessoas_grupo_familiar !== null) {
        cadUnicoQtdGrupo = cad.qtd_pessoas_grupo_familiar;
      }
      if (cad.endereco_resumido) {
        cadUnicoEndereco = cad.endereco_resumido;
      }
      const cadDate = parseBrDate(cad.data_ultima_atualizacao ?? a.data_documento);
      if (cadDate) {
        const diasCad = daysBetween(cadDate, now);
        if (diasCad > 730) {
          alertas.push({
            severidade: "critico",
            titulo: `CadÚnico desatualizado (${doc.nome_original})`,
            detalhe: `Última atualização em ${cad.data_ultima_atualizacao ?? a.data_documento} (mais de 2 anos). O INSS exige CadÚnico atualizado para BPC.`,
          });
        }
      }
      if (cad.renda_per_capita_texto) {
        alertas.push({
          severidade: "info",
          titulo: `Renda declarada no CadÚnico (${doc.nome_original})`,
          detalhe: `Renda informada: ${cad.renda_per_capita_texto}. Confira se está dentro do critério de vulnerabilidade (até 1/4 do salário mínimo ou comprovação de gastos).`,
        });
      }
    }

    // 5. Regras de Comprovante de Residencia
    if (a.comprovante_residencia_detalhes) {
      const cr = a.comprovante_residencia_detalhes;
      if (cr.endereco_resumido) {
        comprovanteEndereco = cr.endereco_resumido;
      }
      const crDate = parseBrDate(cr.data_emissao ?? a.data_documento);
      if (crDate && daysBetween(crDate, now) > 90) {
        alertas.push({
          severidade: "atencao",
          titulo: `Comprovante de residência com mais de 90 dias (${doc.nome_original})`,
          detalhe: `Data identificada: ${cr.data_emissao ?? a.data_documento}. Recomenda-se comprovante recente (últimos 3 meses).`,
        });
      }
      if (cr.em_nome_do_titular === "nao") {
        alertas.push({
          severidade: "atencao",
          titulo: `Comprovante de residência em nome de terceiro (${doc.nome_original})`,
          detalhe:
            "Anexe declaração de residência ou comprovante de vínculo (certidão de casamento/nascimento).",
        });
      }
    }

    // 6. Regras de Laudo / Documento Medico
    if (coveredSlots.has("documento_medico")) {
      const medDate = parseBrDate(a.data_documento);
      if (medDate && daysBetween(medDate, now) > 180) {
        alertas.push({
          severidade: "atencao",
          titulo: `Documento médico antigo (${doc.nome_original})`,
          detalhe: `Emitido em ${a.data_documento} (mais de 6 meses). Para perícia do INSS, prefira laudo atualizado.`,
        });
      }
      if (!a.cid_principal) {
        alertas.push({
          severidade: "atencao",
          titulo: `Documento médico sem CID-10 (${doc.nome_original})`,
          detalhe: "Não foi identificado código CID-10 legível neste arquivo.",
        });
      }
    }
  }

  // Regras cruzadas entre documentos
  if (rgNaoAssina) {
    if (!temProcuracaoOuContrato) {
      alertas.unshift({
        severidade: "critico",
        titulo: "Cliente NÃO ASSINA no RG — Exige assinatura a rogo",
        detalhe:
          "O RG indica que o cliente não assina. O Contrato e a Procuração DEVEM ser assinados a rogo (com 2 testemunhas identificadas e impressão digital).",
      });
    } else if (!temAssinaturaARogo || !temDuasTestemunhas) {
      alertas.unshift({
        severidade: "critico",
        titulo: "Incompatibilidade de assinatura: RG não assina vs Procuração/Contrato",
        detalhe:
          "O RG indica que o cliente não assina, mas a Procuração/Contrato anexada não comprova assinatura a rogo com 2 testemunhas. Regularize antes do protocolo.",
      });
    }
  }

  if (
    cadUnicoQtdGrupo !== null &&
    cadUnicoQtdGrupo > 1 &&
    (docsBySlot.get("grupo_familiar")?.length ?? 0) === 0
  ) {
    alertas.push({
      severidade: "critico",
      titulo: `CadÚnico indica ${cadUnicoQtdGrupo} pessoas no grupo familiar`,
      detalhe:
        "Nenhum documento do Grupo Familiar (RG/CPF ou Certidão de Nascimento dos demais membros) foi identificado na pasta.",
    });
  }

  if (
    cadUnicoEndereco &&
    comprovanteEndereco &&
    cadUnicoEndereco.toLowerCase().slice(0, 12) !==
      comprovanteEndereco.toLowerCase().slice(0, 12)
  ) {
    alertas.push({
      severidade: "atencao",
      titulo: "Possível divergência de endereço (CadÚnico × Comprovante)",
      detalhe: `CadÚnico: "${cadUnicoEndereco}" | Comprovante: "${comprovanteEndereco}". Confira se houve mudança de endereço não atualizada no CRAS.`,
    });
  }

  if (nomesEncontrados.size > 1 && !temCertidaoCivil) {
    alertas.push({
      severidade: "atencao",
      titulo: "Variação de nome entre documentos (ex: solteiro × casado)",
      detalhe: `Nomes detectados nos arquivos: ${Array.from(nomesEncontrados).join(" / ")}. Anexe Certidão de Casamento ou Averbação para evitar exigência no INSS.`,
    });
  }

  // Ignora warning de variavel nao usada caso rgAntigoDetectado seja apenas telemetria
  void rgAntigoDetectado;

  const slots: SlotAuditoriaResultado[] = template.slots.map((slot) => {
    const docs = docsBySlot.get(slot.key) ?? [];
    const status: SlotAuditoriaResultado["status"] =
      docs.length > 0
        ? "presente"
        : slot.obrigatorio
          ? "faltando"
          : "opcional_ausente";
    return {
      ordem: slot.ordem,
      key: slot.key,
      label: slot.label,
      fileSlug: slot.fileSlug,
      obrigatorio: slot.obrigatorio,
      status,
      documentos: docs,
    };
  });

  const obrigatoriosTotal = slots.filter((s) => s.obrigatorio).length;
  const obrigatoriosPresentes = slots.filter(
    (s) => s.obrigatorio && s.status === "presente"
  ).length;
  const faltantes = slots.filter((s) => s.status === "faltando");

  const primeiroNome = params.clienteNome.trim().split(/\s+/)[0] ?? "Cliente";
  const linhasWa: string[] = [
    `Olá, ${primeiroNome}! Tudo bem?`,
    `Para darmos andamento ao seu pedido (${template.titulo}), ainda precisamos dos seguintes documentos:`,
  ];
  if (faltantes.length > 0) {
    for (const f of faltantes) {
      linhasWa.push(`• ${f.label}`);
    }
  } else {
    linhasWa.push("• Todos os documentos obrigatórios já estão na pasta.");
  }
  if (rgNaoAssina) {
    linhasWa.push(
      "• Como consta no RG que não assina, precisaremos colher assinatura a rogo com 2 testemunhas."
    );
  }
  linhasWa.push("Assim que puder, pode nos enviar por aqui mesmo. Obrigado!");

  return {
    beneficio: params.beneficio,
    titulo: template.titulo,
    zipFilename,
    total_arquivos: params.documentos.length,
    total_analisados: totalAnalisados,
    total_pendentes_analise: params.documentos.length - totalAnalisados,
    total_divergentes: divergentes.length,
    obrigatorios_presentes: obrigatoriosPresentes,
    obrigatorios_total: obrigatoriosTotal,
    slots,
    divergentes,
    alertas,
    mensagem_whatsapp_pendencias: linhasWa.join("\n"),
  };
}

export function gerarRelatorioAuditoriaTexto(
  clienteNome: string,
  auditoria: AuditoriaPastaResultado
): string {
  const linhas: string[] = [
    `RELATORIO DE AUDITORIA PRE-PROTOCOLO`,
    `Cliente: ${clienteNome}`,
    `Beneficio: ${auditoria.titulo}`,
    `Gerado em: ${new Date().toLocaleString("pt-BR")}`,
    `Obrigatorios: ${auditoria.obrigatorios_presentes}/${auditoria.obrigatorios_total} | Analisados: ${auditoria.total_analisados}/${auditoria.total_arquivos}`,
    ``,
    `=== CHECKLIST NUMERADO ===`,
  ];

  for (const s of auditoria.slots) {
    const num = String(s.ordem).padStart(2, "0");
    const statusTxt =
      s.status === "presente"
        ? "OK"
        : s.status === "faltando"
          ? "FALTANDO (OBRIGATORIO)"
          : "Opcional ausente";
    const filesTxt =
      s.documentos.length > 0
        ? ` -> ${s.documentos.map((d) => d.nome_original).join(", ")}`
        : "";
    linhas.push(`${num}. [${statusTxt}] ${s.label}${filesTxt}`);
  }

  if (auditoria.alertas.length > 0) {
    linhas.push(``, `=== ALERTAS E INCOERENCIAS ===`);
    for (const al of auditoria.alertas) {
      linhas.push(`[${al.severidade.toUpperCase()}] ${al.titulo}: ${al.detalhe}`);
    }
  }

  if (auditoria.divergentes.length > 0) {
    linhas.push(
      ``,
      `=== ARQUIVOS EXCLUIDOS DO ZIP (TITULAR DIVERGENTE) ===`
    );
    for (const d of auditoria.divergentes) {
      linhas.push(
        `- ${d.nome_original} (Titular: ${d.titular_identificado ?? "nao identificado"}) — ${d.justificativa}`
      );
    }
  }

  return linhas.join("\n");
}
