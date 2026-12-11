"use client";

import { useEffect, useRef, useState } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";

export interface DocumentoViewerItem {
  id: string;
  nome_original: string;
  categoria_documento: string;
  mime_type: "application/pdf" | "image/jpeg" | "image/png";
  tamanho_bytes: number;
  criado_em: string;
  enviado_por_nome: string;
}

interface DocumentAccessResponse {
  signedUrl?: string;
  expiresInSeconds?: number;
  mimeType?: string;
  nomeOriginal?: string;
  error?: string;
  request_id?: string;
}

interface PdfPageHandle {
  getViewport: (opts: { scale: number }) => { width: number; height: number };
  render: (params: {
    canvas: HTMLCanvasElement;
    viewport: { width: number; height: number };
  }) => { promise: Promise<void>; cancel: () => void };
}

interface PdfDocHandle {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageHandle>;
  destroy: () => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function requestSignedAccess(
  docId: string,
  finalidade: "visualizacao" | "download" | "renovacao_leitura"
): Promise<{
  ok: boolean;
  signedUrl?: string;
  nomeOriginal?: string;
  expiresInSeconds?: number;
  error?: string;
}> {
  const res = await fetchJsonSafe<DocumentAccessResponse>(
    `/api/documentos/${docId}/acesso`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ finalidade }),
    }
  );

  if (!res.ok || !res.data?.signedUrl) {
    const msg = res.data?.error ?? "Falha ao emitir acesso temporario ao documento.";
    return {
      ok: false,
      error: res.data?.request_id
        ? `${msg} (Protocolo: ${res.data.request_id})`
        : msg,
    };
  }

  return {
    ok: true,
    signedUrl: res.data.signedUrl,
    nomeOriginal: res.data.nomeOriginal,
    expiresInSeconds: res.data.expiresInSeconds ?? 60,
  };
}

export function DocumentSplitViewer({
  documento,
  onClose,
  onError,
}: {
  documento: DocumentoViewerItem;
  onClose: () => void;
  onError: (message: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<PdfDocHandle | null>(null);

  const [loading, setLoading] = useState(true);
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1.1);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadDocument() {
      const access = await requestSignedAccess(
        documento.id,
        reloadNonce === 0 ? "visualizacao" : "renovacao_leitura"
      );

      if (!active) return;

      if (!access.ok || !access.signedUrl) {
        const errMsg = access.error ?? "Nao foi possivel carregar o documento.";
        setViewerError(errMsg);
        setLoading(false);
        onError(errMsg);
        return;
      }

      setViewerError(null);

      if (documento.mime_type === "application/pdf") {
        try {
          const pdfjsLib = await import("pdfjs-dist");
          if (!active) return;

          pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

          const loadingTask = pdfjsLib.getDocument({
            url: access.signedUrl,
            enableXfa: false,
          });

          const loaded = (await loadingTask.promise) as unknown as PdfDocHandle;
          if (!active) {
            await loaded.destroy();
            return;
          }

          if (pdfDocRef.current) {
            await pdfDocRef.current.destroy();
          }

          pdfDocRef.current = loaded;
          setImageUrl(null);
          setNumPages(loaded.numPages);
          setCurrentPage((prev) =>
            prev >= 1 && prev <= loaded.numPages ? prev : 1
          );
          setLoading(false);
        } catch {
          if (!active) return;
          setViewerError(
            "Nao foi possivel renderizar o PDF. Tente renovar a sessao de leitura."
          );
          setLoading(false);
        }
      } else {
        if (pdfDocRef.current) {
          await pdfDocRef.current.destroy();
          pdfDocRef.current = null;
        }
        setNumPages(0);
        setImageUrl(access.signedUrl);
        setLoading(false);
      }
    }

    void loadDocument();

    return () => {
      active = false;
      if (pdfDocRef.current) {
        void pdfDocRef.current.destroy();
        pdfDocRef.current = null;
      }
    };
  }, [documento.id, documento.mime_type, reloadNonce, onError]);

  useEffect(() => {
    if (
      documento.mime_type !== "application/pdf" ||
      loading ||
      !pdfDocRef.current ||
      !canvasRef.current ||
      currentPage < 1
    ) {
      return;
    }

    let cancelled = false;
    let renderTask: { promise: Promise<void>; cancel: () => void } | null = null;

    async function renderPage() {
      const pdfDoc = pdfDocRef.current;
      const canvas = canvasRef.current;
      if (!pdfDoc || !canvas) return;

      try {
        const page = await pdfDoc.getPage(currentPage);
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);

        renderTask = page.render({ canvas, viewport });
        await renderTask.promise;
      } catch {
        // Ignora cancelamento ao trocar pagina/zoom rapidamente
      }
    }

    void renderPage();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // noop
        }
      }
    };
  }, [documento.mime_type, loading, currentPage, scale, numPages]);

  function handleChangePage(nextPage: number) {
    if (nextPage < 1 || nextPage > numPages) return;
    setCurrentPage(nextPage);
  }

  function handleRenewSession() {
    setLoading(true);
    setViewerError(null);
    setReloadNonce((n) => n + 1);
  }

  async function handleAuditedDownload() {
    setDownloading(true);
    const access = await requestSignedAccess(documento.id, "download");
    setDownloading(false);

    if (!access.ok || !access.signedUrl) {
      onError(access.error ?? "Falha ao baixar documento.");
      return;
    }

    const link = document.createElement("a");
    link.href = access.signedUrl;
    link.download = access.nomeOriginal ?? documento.nome_original;
    link.rel = "noopener noreferrer";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  return (
    <div className="flex h-full flex-col border-b border-slate-200 bg-slate-50 lg:border-b-0 lg:border-r">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">
            {documento.nome_original}
          </p>
          <p className="text-[11px] text-slate-500">
            {documento.categoria_documento} • {formatBytes(documento.tamanho_bytes)} • Enviado por{" "}
            {documento.enviado_por_nome}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleRenewSession}
            className="rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            Renovar leitura
          </button>
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleAuditedDownload()}
            className="rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
          >
            {downloading ? "Gerando..." : "Baixar (auditado)"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
          >
            Fechar preview
          </button>
        </div>
      </div>

      {documento.mime_type === "application/pdf" && numPages > 0 ? (
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-100 px-4 py-2 text-xs text-slate-700">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => handleChangePage(currentPage - 1)}
              className="rounded border border-slate-300 bg-white px-2 py-0.5 disabled:opacity-40"
            >
              Anterior
            </button>
            <span>
              Pagina {currentPage} de {numPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= numPages}
              onClick={() => handleChangePage(currentPage + 1)}
              className="rounded border border-slate-300 bg-white px-2 py-0.5 disabled:opacity-40"
            >
              Proxima
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setScale((s) => Math.max(0.6, Number((s - 0.15).toFixed(2))))}
              className="rounded border border-slate-300 bg-white px-2 py-0.5"
            >
              -
            </button>
            <span>{Math.round(scale * 100)}%</span>
            <button
              type="button"
              onClick={() => setScale((s) => Math.min(2.2, Number((s + 0.15).toFixed(2))))}
              className="rounded border border-slate-300 bg-white px-2 py-0.5"
            >
              +
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex-1 overflow-auto p-4">
        {loading ? (
          <p className="text-xs text-slate-600">
            Carregando documento seguro em Split-View...
          </p>
        ) : viewerError ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
            {viewerError}
          </div>
        ) : documento.mime_type === "application/pdf" ? (
          <div className="flex justify-center">
            <canvas
              ref={canvasRef}
              className="max-w-full rounded border border-slate-300 bg-white shadow-sm"
            />
          </div>
        ) : imageUrl ? (
          <div className="flex justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageUrl}
              alt={documento.nome_original}
              referrerPolicy="no-referrer"
              className="max-h-[75vh] max-w-full rounded border border-slate-300 bg-white object-contain shadow-sm"
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
