"use client";

import { useEffect } from "react";
import { IconX } from "@/shared/ui/icons";

export interface ToastMessage {
  tone: "success" | "error" | "info" | "warning";
  text: string;
}

const TONE_CLASSES: Record<ToastMessage["tone"], string> = {
  success:
    "border-emerald-500/40 bg-emerald-950/95 text-emerald-100 shadow-emerald-950/40",
  error: "border-red-500/40 bg-red-950/95 text-red-100 shadow-red-950/40",
  warning:
    "border-amber-500/40 bg-amber-950/95 text-amber-100 shadow-amber-950/40",
  info: "border-sky-500/40 bg-slate-900/95 text-slate-100 shadow-slate-950/40",
};

export function FloatingToast({
  toast,
  onDismiss,
  durationMs = 4200,
}: {
  toast: ToastMessage | null;
  onDismiss: () => void;
  durationMs?: number;
}) {
  useEffect(() => {
    if (!toast || toast.tone === "error") return;
    const timer = setTimeout(onDismiss, durationMs);
    return () => clearTimeout(timer);
  }, [toast, onDismiss, durationMs]);

  if (!toast) return null;

  return (
    <div
      role={toast.tone === "error" ? "alert" : "status"}
      aria-live="polite"
      className="pointer-events-none fixed bottom-5 right-5 z-[60] flex max-w-md justify-end"
    >
      <div
        className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-xs font-medium shadow-xl backdrop-blur-sm ${TONE_CLASSES[toast.tone]}`}
      >
        <span className="leading-5">{toast.text}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Fechar aviso"
          className="shrink-0 rounded p-0.5 opacity-75 transition hover:opacity-100"
        >
          <IconX className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
