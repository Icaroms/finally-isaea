"use client";

import { useSyncExternalStore } from "react";
import { IconMoon, IconSun } from "@/shared/ui/icons";

export type ThemeMode = "light" | "dark";

const THEME_STORAGE_KEY = "gestorprev_theme";
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(callback: () => void) {
  listeners.add(callback);

  function handleStorage(event: StorageEvent) {
    if (event.key === THEME_STORAGE_KEY) {
      const next: ThemeMode = event.newValue === "dark" ? "dark" : "light";
      document.documentElement.classList.toggle("dark", next === "dark");
      callback();
    }
  }

  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", handleStorage);
  };
}

function getSnapshot(): ThemeMode {
  if (typeof document === "undefined") return "light";
  return document.documentElement.classList.contains("dark")
    ? "dark"
    : "light";
}

function getServerSnapshot(): ThemeMode {
  return "light";
}

export function setThemeMode(mode: ThemeMode) {
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("dark", mode === "dark");
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Armazenamento indisponivel (modo privado estrito)
  }
  notifyListeners();
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  function toggleTheme() {
    setThemeMode(theme === "dark" ? "light" : "dark");
  }

  return { theme, setTheme: setThemeMode, toggleTheme };
}

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Ativar modo claro" : "Ativar modo escuro"}
      title={isDark ? "Ativar modo claro" : "Ativar modo escuro"}
      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
    >
      {isDark ? (
        <IconSun className="h-4 w-4 text-amber-400" />
      ) : (
        <IconMoon className="h-4 w-4 text-[var(--brand-primary)]" />
      )}
      {!compact ? (
        <span>{isDark ? "Modo Claro" : "Modo Escuro"}</span>
      ) : null}
    </button>
  );
}
