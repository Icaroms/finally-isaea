"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

interface MeResponse {
  id: string;
  nome_completo: string;
  email: string;
  papel: string;
  status: string;
}

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [colaborador, setColaborador] = useState<MeResponse | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setErrorMessage(null);

    try {
      const loginRes = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const loginData = (await loginRes.json()) as { error?: string };

      if (!loginRes.ok) {
        setErrorMessage(loginData.error ?? "Credenciais invalidas.");
        setColaborador(null);
        return;
      }

      const meRes = await fetch("/api/me", {
        method: "GET",
        cache: "no-store",
      });

      const meData = (await meRes.json()) as MeResponse & { error?: string };

      if (!meRes.ok) {
        setErrorMessage(
          meData.error ?? "Acesso nao autorizado para este colaborador."
        );
        setColaborador(null);
        return;
      }

      setColaborador(meData);
      setPassword("");
    } catch {
      setErrorMessage("Falha de comunicacao ao tentar autenticar.");
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    setLoading(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setColaborador(null);
      setErrorMessage(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 py-12">
      <section className="w-full rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">
          Acesso da Equipe
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Entre com seu e-mail corporativo convidado pela administracao.
        </p>

        {colaborador ? (
          <div className="mt-6 space-y-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <p className="font-medium">Sessao autenticada via cookie HttpOnly</p>
            <dl className="space-y-1 text-xs">
              <div>
                <dt className="inline font-semibold">Nome: </dt>
                <dd className="inline">{colaborador.nome_completo}</dd>
              </div>
              <div>
                <dt className="inline font-semibold">Papel: </dt>
                <dd className="inline">{colaborador.papel}</dd>
              </div>
              <div>
                <dt className="inline font-semibold">Status: </dt>
                <dd className="inline">{colaborador.status}</dd>
              </div>
            </dl>
            <div className="flex gap-2">
              <Link
                href="/casos"
                className="flex-1 rounded-lg bg-slate-900 px-3 py-2 text-center text-xs font-medium text-white transition hover:bg-slate-800"
              >
                Casos
              </Link>
              <Link
                href="/mfa"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-center text-xs font-medium text-slate-800 transition hover:bg-slate-50"
              >
                Verificar MFA
              </Link>
              <Link
                href="/equipe"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-center text-xs font-medium text-slate-800 transition hover:bg-slate-50"
              >
                Equipe
              </Link>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loading}
              className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              Encerrar sessao
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="email"
                className="block text-xs font-medium text-slate-700"
              >
                E-mail corporativo
              </label>
              <input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                placeholder="nome@escritorio.com.br"
              />
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-xs font-medium text-slate-700"
              >
                Senha
              </label>
              <input
                id="password"
                name="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            {errorMessage ? (
              <p
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {errorMessage}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              {loading ? "Entrando..." : "Entrar"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
