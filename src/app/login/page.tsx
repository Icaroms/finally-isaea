"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import { IconLock, IconShield } from "@/shared/ui/icons";
import {
  Alert,
  Badge,
  BrandLogo,
  Button,
  Card,
  FieldLabel,
  Input,
} from "@/shared/ui/primitives";
import { ThemeToggle } from "@/shared/ui/theme";

interface MeResponse {
  id: string;
  nome_completo: string;
  email: string;
  papel: string;
  status: string;
}

interface ApiErrorResponse {
  error?: string;
  request_id?: string;
}

function formatAuthError(
  fallback: string,
  data: ApiErrorResponse | null
): string {
  const base = data?.error ?? fallback;
  return data?.request_id ? `${base} (Protocolo: ${data.request_id})` : base;
}

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const erro = new URLSearchParams(window.location.search).get("erro");
    if (erro === "convite_invalido") {
      return "O link de convite expirou ou já foi utilizado. Solicite um novo link ao administrador em Equipe e Acessos.";
    }
    return null;
  });
  const [colaborador, setColaborador] = useState<MeResponse | null>(null);
  const [sendingReset, setSendingReset] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchJsonSafe<MeResponse & ApiErrorResponse>("/api/me", {
      method: "GET",
      cache: "no-store",
    }).then((res) => {
      if (!active) return;
      if (res.ok && res.data?.id) {
        setColaborador(res.data);
      }
      setCheckingSession(false);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setErrorMessage(null);

    try {
      const loginRes = await fetchJsonSafe<ApiErrorResponse>(
        "/api/auth/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
        }
      );

      if (!loginRes.ok) {
        setErrorMessage(
          formatAuthError("Credenciais invalidas.", loginRes.data)
        );
        setColaborador(null);
        return;
      }

      const meRes = await fetchJsonSafe<MeResponse & ApiErrorResponse>(
        "/api/me",
        {
          method: "GET",
          cache: "no-store",
        }
      );

      if (!meRes.ok || !meRes.data?.id) {
        setErrorMessage(
          formatAuthError(
            "Acesso nao autorizado para este colaborador.",
            meRes.data
          )
        );
        setColaborador(null);
        return;
      }

      setColaborador(meRes.data);
      setPassword("");
    } catch {
      setErrorMessage("Falha de comunicacao ao tentar autenticar.");
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword() {
    if (!email.trim()) {
      setErrorMessage(
        "Digite seu e-mail corporativo acima antes de solicitar o link de senha."
      );
      return;
    }
    setSendingReset(true);
    setErrorMessage(null);
    setResetFeedback(null);
    try {
      const res = await fetchJsonSafe<{ message?: string; error?: string }>(
        "/api/auth/forgot-password",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email.trim() }),
        }
      );
      if (!res.ok) {
        setErrorMessage(
          res.data?.error ?? "Não foi possível enviar o link agora."
        );
        return;
      }
      setResetFeedback(
        res.data?.message ??
          "Link de definição/redefinição de senha enviado. Confira sua caixa de entrada e spam."
      );
    } finally {
      setSendingReset(false);
    }
  }

  async function handleLogout() {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetchJsonSafe<ApiErrorResponse>("/api/auth/logout", {
        method: "POST",
      });
      if (!res.ok) {
        setErrorMessage(
          formatAuthError(
            "Nao foi possivel encerrar a sessao. Tente novamente.",
            res.data
          )
        );
        return;
      }
      setColaborador(null);
    } catch {
      setErrorMessage(
        "Falha de comunicacao ao encerrar sessao. O cookie pode permanecer ativo."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="gp-themed grid min-h-screen bg-[var(--surface-canvas)] text-[var(--text-primary)] transition-colors duration-150 lg:grid-cols-12">
      {/* Painel institucional esquerdo (Desktop) */}
      <aside className="hidden flex-col justify-between bg-[#0f223d] p-10 text-slate-100 lg:col-span-5 lg:flex">
        <div>
          <Link href="/" className="inline-block">
            <BrandLogo inverted />
          </Link>

          <div className="mt-14 space-y-4">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-600/70 bg-slate-800/60 px-3 py-1 text-[11px] font-medium text-slate-200">
              <IconShield className="h-3.5 w-3.5 text-sky-300" />
              Conformidade LGPD (Art. 11)
            </span>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              Operacao previdenciaria centralizada, auditavel e segura.
            </h1>
            <p className="text-sm leading-6 text-slate-300">
              Controle integrado de colaboradores, clientes, prazos fatais do
              INSS e acervo documental privado em ambiente interno protegido.
            </p>
          </div>
        </div>

        <div className="space-y-3 border-t border-slate-700/80 pt-6 text-xs text-slate-300">
          <div className="flex items-center gap-2.5">
            <IconLock className="h-4 w-4 text-sky-300" />
            <span>Sessao HttpOnly com RLS ativo no PostgreSQL</span>
          </div>
          <p className="text-[11px] text-slate-400">
            Acesso restrito a membros ativos convidados pela administracao.
          </p>
        </div>
      </aside>

      {/* Area de autenticacao */}
      <main className="flex flex-col justify-between px-6 py-8 sm:px-10 lg:col-span-7">
        <div className="flex items-center justify-between">
          <div className="lg:hidden">
            <Link href="/">
              <BrandLogo />
            </Link>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <ThemeToggle />
          </div>
        </div>

        <div className="mx-auto my-auto w-full max-w-md py-8">
          <Card className="p-7 sm:p-8">
            <div className="space-y-1.5">
              <h2 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                Acesso da Equipe
              </h2>
              <p className="text-sm text-[var(--text-muted)]">
                Entre com seu e-mail corporativo vinculado ao GestorPrev.
              </p>
            </div>

            {checkingSession ? (
              <p className="mt-6 text-sm text-[var(--text-muted)]">
                Verificando sessao ativa...
              </p>
            ) : colaborador ? (
              <div className="mt-6 space-y-5">
                <Alert tone="success">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      Sessao autenticada via cookie HttpOnly
                    </span>
                    <Badge tone="success">{colaborador.status}</Badge>
                  </div>
                  <dl className="mt-3 space-y-1 text-xs">
                    <div>
                      <dt className="inline font-semibold">Colaborador: </dt>
                      <dd className="inline">{colaborador.nome_completo}</dd>
                    </div>
                    <div>
                      <dt className="inline font-semibold">E-mail: </dt>
                      <dd className="inline">{colaborador.email}</dd>
                    </div>
                    <div>
                      <dt className="inline font-semibold">Papel RBAC: </dt>
                      <dd className="inline uppercase">{colaborador.papel}</dd>
                    </div>
                  </dl>
                </Alert>

                {errorMessage ? (
                  <Alert tone="error" role="alert" className="text-xs">
                    {errorMessage}
                  </Alert>
                ) : null}

                <div className="grid grid-cols-3 gap-2">
                  <Link
                    href="/clientes"
                    className="rounded-lg bg-[var(--brand-primary)] px-3 py-2 text-center text-xs font-medium text-white transition hover:bg-[var(--brand-primary-hover)]"
                  >
                    Clientes
                  </Link>
                  <Link
                    href="/mfa"
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2 text-center text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--surface-muted)]"
                  >
                    MFA (aal2)
                  </Link>
                  <Link
                    href="/equipe"
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2 text-center text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--surface-muted)]"
                  >
                    Equipe
                  </Link>
                </div>

                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleLogout}
                  disabled={loading}
                  className="w-full"
                >
                  {loading ? "Encerrando..." : "Encerrar sessao"}
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <FieldLabel htmlFor="email">E-mail corporativo</FieldLabel>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nome@escritorio.com.br"
                    className="mt-1"
                  />
                </div>

                <div>
                  <FieldLabel htmlFor="password">Senha</FieldLabel>
                  <Input
                    id="password"
                    name="password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1"
                  />
                </div>

                {errorMessage ? (
                  <Alert tone="error" role="alert" className="text-xs">
                    {errorMessage}
                  </Alert>
                ) : null}

                {resetFeedback ? (
                  <Alert tone="success" role="status" className="text-xs">
                    {resetFeedback}
                  </Alert>
                ) : null}

                <Button type="submit" disabled={loading} className="w-full py-2.5">
                  {loading ? "Entrando..." : "Entrar no GestorPrev"}
                </Button>

                <div className="pt-1 text-center">
                  <button
                    type="button"
                    disabled={sendingReset}
                    onClick={() => void handleForgotPassword()}
                    className="text-xs font-medium text-[var(--brand-text)] hover:underline disabled:opacity-50"
                  >
                    {sendingReset
                      ? "Enviando link de acesso..."
                      : "Esqueci minha senha / Primeiro acesso"}
                  </button>
                </div>
              </form>
            )}
          </Card>
        </div>

        <p className="text-center text-xs text-[var(--text-muted)]">
          GestorPrev • Plataforma interna com acesso monitorado
        </p>
      </main>
    </div>
  );
}
