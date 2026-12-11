"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import {
  IconBriefcase,
  IconLogOut,
  IconMenu,
  IconPanelLeft,
  IconShield,
  IconUsers,
  IconX,
} from "@/shared/ui/icons";
import { Alert, Badge, BrandLogo } from "@/shared/ui/primitives";
import { ThemeToggle } from "@/shared/ui/theme";

interface MeSummary {
  id: string;
  nome_completo: string;
  email: string;
  papel: string;
}

const MAIN_NAV_ITEMS = [
  {
    href: "/clientes",
    label: "Clientes",
    icon: IconUsers,
  },
  {
    href: "/casos",
    label: "Casos & Prazos",
    icon: IconBriefcase,
  },
] as const;

const SETTINGS_NAV_ITEMS = [
  {
    href: "/equipe",
    label: "Equipe e Acessos",
    icon: IconUsers,
  },
  {
    href: "/mfa",
    label: "Seguranca (MFA)",
    icon: IconShield,
  },
] as const;

function SidebarBody({
  collapsed,
  pathname,
  me,
  loggingOut,
  onToggleCollapse,
  onNavigate,
  onLogout,
  mobile = false,
}: {
  collapsed: boolean;
  pathname: string;
  me: MeSummary | null;
  loggingOut: boolean;
  onToggleCollapse: () => void;
  onNavigate?: () => void;
  onLogout: () => void;
  mobile?: boolean;
}) {
  return (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div
          className={`flex h-14 items-center border-b border-[var(--border-subtle)] px-3 ${
            collapsed && !mobile ? "justify-center" : "justify-between"
          }`}
        >
          <Link href="/" onClick={onNavigate} className="focus:outline-none">
            <BrandLogo collapsed={collapsed && !mobile} />
          </Link>
          {mobile ? (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Fechar menu"
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
            >
              <IconX className="h-4 w-4" />
            </button>
          ) : !collapsed ? (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Recolher barra lateral"
              title="Recolher barra lateral"
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
            >
              <IconPanelLeft className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        {collapsed && !mobile ? (
          <div className="flex justify-center border-b border-[var(--border-subtle)] py-2">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expandir barra lateral"
              title="Expandir barra lateral"
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
            >
              <IconPanelLeft className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        <nav aria-label="Navegacao principal" className="space-y-1 p-2.5">
          {MAIN_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                title={collapsed && !mobile ? item.label : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  collapsed && !mobile ? "justify-center px-2" : ""
                } ${
                  active
                    ? "bg-[var(--brand-soft)] text-[var(--brand-text)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed || mobile ? (
                  <span className="truncate">{item.label}</span>
                ) : null}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-[var(--border-subtle)] p-2.5">
        <div className="mb-2.5 space-y-1">
          {!collapsed || mobile ? (
            <p className="px-3 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Configuracoes
            </p>
          ) : null}
          {SETTINGS_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                title={collapsed && !mobile ? item.label : undefined}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  collapsed && !mobile ? "justify-center px-2" : ""
                } ${
                  active
                    ? "bg-[var(--brand-soft)] text-[var(--brand-text)]"
                    : "text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                {!collapsed || mobile ? (
                  <span className="truncate">{item.label}</span>
                ) : null}
              </Link>
            );
          })}
        </div>

        <div className="border-t border-[var(--border-subtle)] pt-2.5">
          {me ? (
          <div
            className={`mb-2 rounded-lg bg-[var(--surface-muted)] p-2.5 ${
              collapsed && !mobile ? "text-center" : ""
            }`}
          >
            {!collapsed || mobile ? (
              <>
                <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  {me.nome_completo}
                </p>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="truncate text-[11px] text-[var(--text-muted)]">
                    {me.email}
                  </span>
                  <Badge tone="brand">{me.papel}</Badge>
                </div>
              </>
            ) : (
              <span
                title={`${me.nome_completo} (${me.papel})`}
                className="text-xs font-semibold text-[var(--text-primary)]"
              >
                {me.nome_completo.slice(0, 2).toUpperCase()}
              </span>
            )}
          </div>
        ) : null}

        <button
          type="button"
          disabled={loggingOut}
          onClick={onLogout}
          title={collapsed && !mobile ? "Encerrar sessao" : undefined}
          className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] disabled:opacity-60 ${
            collapsed && !mobile ? "justify-center px-2" : ""
          }`}
        >
          <IconLogOut className="h-4 w-4 shrink-0" />
          {!collapsed || mobile ? (
            <span>{loggingOut ? "Saindo..." : "Encerrar sessao"}</span>
          ) : null}
        </button>
        </div>
      </div>
    </div>
  );
}

export function AppShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [me, setMe] = useState<MeSummary | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchJsonSafe<MeSummary>("/api/me", { cache: "no-store" }).then(
      (res) => {
        if (!active) return;
        if (res.ok && res.data?.id) {
          setMe(res.data);
        }
      }
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  async function handleLogout() {
    setLoggingOut(true);
    setLogoutError(null);
    try {
      const res = await fetchJsonSafe<{ error?: string }>("/api/auth/logout", {
        method: "POST",
      });
      if (!res.ok) {
        setLogoutError(
          res.data?.error ??
            "Nao foi possivel encerrar a sessao. Tente novamente."
        );
        return;
      }
      router.push("/login");
      router.refresh();
    } catch {
      setLogoutError(
        "Falha de comunicacao ao encerrar sessao. O cookie pode permanecer ativo."
      );
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="gp-themed flex min-h-screen bg-[var(--surface-canvas)] text-[var(--text-primary)] transition-colors duration-150">
      {/* Sidebar desktop colapsavel */}
      <aside
        className={`hidden shrink-0 border-r border-[var(--border-subtle)] bg-[var(--surface-card)] transition-all duration-200 lg:block ${
          collapsed ? "w-16" : "w-64"
        }`}
      >
        <div className="sticky top-0 h-screen">
          <SidebarBody
            collapsed={collapsed}
            pathname={pathname}
            me={me}
            loggingOut={loggingOut}
            onToggleCollapse={() => setCollapsed((v) => !v)}
            onLogout={() => void handleLogout()}
          />
        </div>
      </aside>

      {/* Drawer mobile */}
      {mobileOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menu de navegacao"
          className="fixed inset-0 z-40 flex lg:hidden"
        >
          <button
            type="button"
            aria-label="Fechar menu lateral"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-slate-950/50"
          />
          <aside className="relative z-10 h-full w-64 border-r border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-xl">
            <SidebarBody
              collapsed={false}
              mobile
              pathname={pathname}
              me={me}
              loggingOut={loggingOut}
              onToggleCollapse={() => setMobileOpen(false)}
              onNavigate={() => setMobileOpen(false)}
              onLogout={() => void handleLogout()}
            />
          </aside>
        </div>
      ) : null}

      {/* Coluna principal com topo compacto */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--surface-card)]/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Abrir menu"
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] lg:hidden"
            >
              <IconMenu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold tracking-tight text-[var(--text-primary)]">
                {title}
              </h1>
              {subtitle ? (
                <p className="hidden truncate text-xs text-[var(--text-muted)] sm:block">
                  {subtitle}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {actions}
            <ThemeToggle />
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          {logoutError ? (
            <Alert tone="error" role="alert" className="mb-4 text-xs">
              {logoutError}
            </Alert>
          ) : null}
          {children}
        </main>
      </div>
    </div>
  );
}
