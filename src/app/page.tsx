import Link from "next/link";
import { IconLock, IconShield } from "@/shared/ui/icons";
import { Badge, BrandLogo, Card } from "@/shared/ui/primitives";
import { ThemeToggle } from "@/shared/ui/theme";

export default function HomePage() {
  return (
    <div className="gp-themed flex min-h-screen flex-col bg-[var(--surface-canvas)] text-[var(--text-primary)] transition-colors duration-150">
      <header className="border-b border-[var(--border-subtle)] bg-[var(--surface-card)]">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-6">
          <BrandLogo />
          <div className="flex items-center gap-3">
            <ThemeToggle compact />
            <Link
              href="/login"
              className="rounded-lg bg-[var(--brand-primary)] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[var(--brand-primary-hover)]"
            >
              Entrar
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-6 py-12">
        <div className="grid items-center gap-8 lg:grid-cols-5">
          <div className="space-y-5 lg:col-span-3">
            <Badge tone="brand">Ambiente Interno Restrito</Badge>
            <h1 className="text-3xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-4xl">
              Gestao Previdenciaria com Controle de Acesso e Conformidade LGPD
            </h1>
            <p className="text-sm leading-6 text-[var(--text-secondary)]">
              Plataforma corporativa exclusiva para colaboradores convidados do
              escritorio. Sessao protegida via cookies HttpOnly, verificacao
              em dois fatores (MFA) e trilha de auditoria imutavel.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/login"
                className="inline-flex items-center justify-center rounded-lg bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-[var(--brand-primary-hover)]"
              >
                Acessar GestorPrev
              </Link>
              <Link
                href="/mfa"
                className="inline-flex items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]"
              >
                Verificar MFA (aal2)
              </Link>
            </div>
          </div>

          <div className="space-y-3 lg:col-span-2">
            <Card className="p-5">
              <div className="flex items-start gap-3">
                <span className="rounded-lg bg-[var(--brand-soft)] p-2 text-[var(--brand-text)]">
                  <IconLock className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Acesso Fechado por Convite
                  </h2>
                  <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">
                    Cadastro publico bloqueado. Somente contas corporativas
                    ativadas por administradores autenticados acessam o sistema.
                  </p>
                </div>
              </div>
            </Card>

            <Card className="p-5">
              <div className="flex items-start gap-3">
                <span className="rounded-lg bg-[var(--brand-soft)] p-2 text-[var(--brand-text)]">
                  <IconShield className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Protecao de Dados Sensiveis
                  </h2>
                  <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">
                    Barreira dupla via BFF e Row Level Security (PostgreSQL)
                    com mascaramento de CPF, storage privado e auditoria.
                  </p>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </main>
    </div>
  );
}
