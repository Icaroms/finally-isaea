import { PDFDocument } from "pdf-lib";
import type { DocumentoSlotKey } from "@/modules/ia/schemas";

export interface PdfPageSegmentInput {
  categoria: DocumentoSlotKey;
  pagina_inicio: number;
  pagina_fim: number;
}

export interface PdfSplitOutputPart {
  categoria: DocumentoSlotKey;
  bytes: Uint8Array;
  pages: number[];
}

/**
 * Separa um PDF multipagina em multiplos PDFs individuais por categoria,
 * preservando a ordem das paginas e sem perder nenhuma pagina nao mapeada.
 * Retorna null se o PDF nao precisar ser dividido (1 pagina ou 1 unica categoria cobrindo tudo).
 */
export async function splitPdfBySegments(
  pdfBytes: Uint8Array,
  segments: PdfPageSegmentInput[]
): Promise<PdfSplitOutputPart[] | null> {
  if (!segments || segments.length === 0) return null;

  let srcDoc: PDFDocument;
  try {
    srcDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  } catch {
    return null;
  }

  const totalPages = srcDoc.getPageCount();
  if (totalPages <= 1) return null;

  // Agrupa indices 0-based por categoria preservando ordem de aparicao
  const pagesByCategory = new Map<DocumentoSlotKey, number[]>();
  const mappedPages = new Set<number>();

  for (const seg of segments) {
    const start = Math.max(1, Math.min(totalPages, Math.floor(seg.pagina_inicio)));
    const end = Math.max(start, Math.min(totalPages, Math.floor(seg.pagina_fim)));
    const list = pagesByCategory.get(seg.categoria) ?? [];
    for (let p = start; p <= end; p++) {
      const idx = p - 1;
      if (!list.includes(idx)) {
        list.push(idx);
      }
      mappedPages.add(idx);
    }
    pagesByCategory.set(seg.categoria, list);
  }

  // Se nao ha pelo menos 2 categorias distintas, nao precisa dividir o PDF inteiro
  if (pagesByCategory.size < 2) {
    return null;
  }

  // Paginas eventualmente nao mapeadas vao para "outro" para nunca perder nada
  const unmapped: number[] = [];
  for (let idx = 0; idx < totalPages; idx++) {
    if (!mappedPages.has(idx)) {
      unmapped.push(idx);
    }
  }
  if (unmapped.length > 0) {
    const outroList = pagesByCategory.get("outro") ?? [];
    for (const idx of unmapped) {
      if (!outroList.includes(idx)) outroList.push(idx);
    }
    pagesByCategory.set("outro", outroList);
  }

  const parts: PdfSplitOutputPart[] = [];
  for (const [categoria, pageIndices] of pagesByCategory.entries()) {
    if (pageIndices.length === 0) continue;
    const sortedIndices = [...pageIndices].sort((a, b) => a - b);
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(srcDoc, sortedIndices);
    for (const page of copied) {
      outDoc.addPage(page);
    }
    const outBytes = await outDoc.save();
    parts.push({
      categoria,
      bytes: new Uint8Array(outBytes),
      pages: sortedIndices.map((i) => i + 1),
    });
  }

  return parts.length > 1 ? parts : null;
}
