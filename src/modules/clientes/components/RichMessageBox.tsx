"use client";

import { useRef, type ReactNode } from "react";

interface RichMessageEditorProps {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  rows?: number;
  required?: boolean;
}

export function RichMessageEditor({
  id,
  value,
  onChange,
  placeholder,
  rows = 4,
  required = false,
}: RichMessageEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  function applyFormat(
    mode: "bold" | "bullet" | "number" | "checkbox"
  ) {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const selected = value.slice(start, end);

    let insert = "";
    if (mode === "bold") {
      insert = `**${selected || "texto em negrito"}**`;
    } else if (mode === "bullet") {
      const prefix = start > 0 && value[start - 1] !== "\n" ? "\n" : "";
      insert = `${prefix}- ${selected || "Item da lista"}`;
    } else if (mode === "number") {
      const prefix = start > 0 && value[start - 1] !== "\n" ? "\n" : "";
      insert = `${prefix}1. ${selected || "Item numerado"}`;
    } else {
      const prefix = start > 0 && value[start - 1] !== "\n" ? "\n" : "";
      insert = `${prefix}- [ ] ${selected || "Pendencia / documento"}`;
    }

    const next = value.slice(0, start) + insert + value.slice(end);
    onChange(next);

    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        const pos = start + insert.length;
        textareaRef.current.setSelectionRange(pos, pos);
      }
    });
  }

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] focus-within:border-[var(--brand-primary)] focus-within:ring-2 focus-within:ring-[var(--brand-ring)]">
      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--surface-muted)]/60 px-2 py-1.5 text-[11px]">
        <button
          type="button"
          onClick={() => applyFormat("bold")}
          title="Negrito (**texto**)"
          className="rounded px-2 py-0.5 font-bold text-[var(--text-primary)] hover:bg-[var(--surface-card)]"
        >
          B
        </button>
        <button
          type="button"
          onClick={() => applyFormat("bullet")}
          title="Lista com pontos"
          className="rounded px-2 py-0.5 font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)]"
        >
          • Lista
        </button>
        <button
          type="button"
          onClick={() => applyFormat("number")}
          title="Lista numerada"
          className="rounded px-2 py-0.5 font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)]"
        >
          1. Numerada
        </button>
        <button
          type="button"
          onClick={() => applyFormat("checkbox")}
          title="Checklist"
          className="rounded px-2 py-0.5 font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)]"
        >
          ☑ Checklist
        </button>
      </div>
      <textarea
        ref={textareaRef}
        id={id}
        rows={rows}
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full resize-y bg-transparent px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
      />
    </div>
  );
}

function renderInlineBold(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[var(--text-primary)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function RichMessageContent({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <div className="space-y-1 text-sm leading-5 text-[var(--text-secondary)]">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trimEnd();
        if (!line.trim()) {
          return <div key={idx} className="h-1.5" />;
        }

        const checkUnchecked = line.match(/^\s*-\s*\[\s\]\s+(.*)$/);
        if (checkUnchecked) {
          return (
            <div key={idx} className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className="mt-0.5 inline-block h-3.5 w-3.5 shrink-0 rounded border border-[var(--border-strong)]"
              />
              <span>{renderInlineBold(checkUnchecked[1])}</span>
            </div>
          );
        }

        const checkChecked = line.match(/^\s*-\s*\[[xX]\]\s+(.*)$/);
        if (checkChecked) {
          return (
            <div key={idx} className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className="mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded bg-[var(--brand-primary)] text-[10px] text-white"
              >
                ✓
              </span>
              <span className="line-through opacity-80">
                {renderInlineBold(checkChecked[1])}
              </span>
            </div>
          );
        }

        const bullet = line.match(/^\s*[-•]\s+(.*)$/);
        if (bullet) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span aria-hidden="true" className="text-[var(--brand-text)]">
                •
              </span>
              <span>{renderInlineBold(bullet[1])}</span>
            </div>
          );
        }

        const numbered = line.match(/^\s*(\d+\.)\s+(.*)$/);
        if (numbered) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="font-semibold text-[var(--text-primary)]">
                {numbered[1]}
              </span>
              <span>{renderInlineBold(numbered[2])}</span>
            </div>
          );
        }

        return <p key={idx}>{renderInlineBold(line)}</p>;
      })}
    </div>
  );
}
