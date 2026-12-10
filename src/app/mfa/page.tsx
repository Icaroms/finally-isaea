"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";

interface MfaFactor {
  id: string;
  friendly_name: string;
  status: string;
}

interface MfaStatusResponse {
  currentLevel: string | null;
  nextLevel: string | null;
  factors: MfaFactor[];
  error?: string;
  request_id?: string;
}

interface EnrollResponse {
  factorId: string;
  qrCode: string;
  secret: string;
  error?: string;
  request_id?: string;
}

async function queryMfaStatus(): Promise<
  | { kind: "unauthenticated" }
  | { kind: "error"; message: string }
  | { kind: "ok"; data: MfaStatusResponse }
> {
  try {
    const res = await fetchJsonSafe<MfaStatusResponse>("/api/auth/mfa/status", {
      method: "GET",
      cache: "no-store",
    });
    if (res.status === 401) {
      return { kind: "unauthenticated" };
    }
    if (!res.ok || !res.data) {
      const protocol = res.data?.request_id
        ? ` (Protocolo: ${res.data.request_id})`
        : "";
      return {
        kind: "error",
        message: `${res.data?.error ?? "Nao foi possivel consultar status MFA."}${protocol}`,
      };
    }
    return { kind: "ok", data: res.data };
  } catch {
    return {
      kind: "error",
      message: "Falha de comunicacao ao verificar MFA.",
    };
  }
}

export default function MfaPage() {
  const [statusData, setStatusData] = useState<MfaStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [enrollData, setEnrollData] = useState<EnrollResponse | null>(null);
  const [selectedFactorId, setSelectedFactorId] = useState<string>("");
  const [code, setCode] = useState("");
  const [unauthenticated, setUnauthenticated] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const result = await queryMfaStatus();
    if (result.kind === "unauthenticated") {
      setUnauthenticated(true);
      setStatusData(null);
    } else if (result.kind === "error") {
      setErrorMsg(result.message);
    } else {
      setUnauthenticated(false);
      setStatusData(result.data);
      if (result.data.factors.length > 0) {
        setSelectedFactorId((prev) => prev || result.data.factors[0].id);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void queryMfaStatus().then((result) => {
      if (!active) return;
      if (result.kind === "unauthenticated") {
        setUnauthenticated(true);
        setStatusData(null);
      } else if (result.kind === "error") {
        setErrorMsg(result.message);
      } else {
        setUnauthenticated(false);
        setStatusData(result.data);
        if (result.data.factors.length > 0) {
          setSelectedFactorId((prev) => prev || result.data.factors[0].id);
        }
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleStartEnroll() {
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetchJsonSafe<EnrollResponse>("/api/auth/mfa/enroll", {
        method: "POST",
      });
      if (!res.ok || !res.data) {
        const protocol = res.data?.request_id
          ? ` (Protocolo: ${res.data.request_id})`
          : "";
        setErrorMsg(
          `${res.data?.error ?? "Falha ao iniciar ativacao do MFA."}${protocol}`
        );
        return;
      }
      setEnrollData(res.data);
      setSelectedFactorId(res.data.factorId);
    } catch {
      setErrorMsg("Erro ao iniciar configuracao TOTP.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFactorId) {
      setErrorMsg("Selecione ou ative um fator autenticador primeiro.");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetchJsonSafe<{
        ok?: boolean;
        error?: string;
        request_id?: string;
      }>("/api/auth/mfa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          factorId: selectedFactorId,
          code,
        }),
      });
      if (!res.ok) {
        const protocol = res.data?.request_id
          ? ` (Protocolo: ${res.data.request_id})`
          : "";
        setErrorMsg(`${res.data?.error ?? "Codigo MFA invalido."}${protocol}`);
        return;
      }
      setCode("");
      setEnrollData(null);
      setSuccessMsg("Sessao elevada para nivel aal2 com sucesso.");
      await loadStatus();
    } catch {
      setErrorMsg("Erro ao verificar codigo MFA.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-6 py-12">
      <section className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-xl font-semibold text-slate-900">
            Autenticacao em Dois Fatores (MFA)
          </h1>
          <div className="flex items-center gap-3">
            <Link
              href="/casos"
              className="text-xs font-medium text-slate-700 underline hover:text-slate-900"
            >
              Casos
            </Link>
            <Link
              href="/equipe"
              className="text-xs font-medium text-slate-700 underline hover:text-slate-900"
            >
              Equipe
            </Link>
          </div>
        </div>

        <p className="mt-1 text-sm text-slate-600">
          Operacoes administrativas exigem sessao verificada em nivel{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">
            aal2
          </code>
          .
        </p>

        {loading ? (
          <p className="mt-6 text-sm text-slate-500">Carregando status MFA...</p>
        ) : unauthenticated ? (
          <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p>Voce precisa fazer login antes de gerenciar ou validar MFA.</p>
            <Link
              href="/login"
              className="mt-3 inline-block rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white"
            >
              Ir para Login
            </Link>
          </div>
        ) : (
          <div className="mt-6 space-y-6">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Nivel atual da sessao:</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    statusData?.currentLevel === "aal2"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {statusData?.currentLevel ?? "desconhecido"}
                </span>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Fatores verificados: {statusData?.factors.length ?? 0}
              </p>
            </div>

            {statusData?.factors.length === 0 && !enrollData ? (
              <div className="space-y-3">
                <p className="text-sm text-slate-700">
                  Nenhum aplicativo autenticador configurado nesta conta.
                </p>
                <button
                  type="button"
                  onClick={handleStartEnroll}
                  disabled={submitting}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {submitting ? "Preparando..." : "Ativar MFA (TOTP)"}
                </button>
              </div>
            ) : null}

            {enrollData ? (
              <div className="space-y-3 rounded-lg border border-slate-200 p-4">
                <p className="text-xs font-medium text-slate-800">
                  1. Escaneie o QR Code no aplicativo autenticador (ou informe a
                  chave manual):
                </p>
                <div className="flex justify-center bg-white p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={enrollData.qrCode}
                    alt="QR Code para configuracao MFA"
                    className="h-44 w-44"
                  />
                </div>
                <p className="break-all rounded bg-slate-100 p-2 font-mono text-xs text-slate-700">
                  Chave manual: {enrollData.secret}
                </p>
              </div>
            ) : null}

            {selectedFactorId && statusData?.currentLevel !== "aal2" ? (
              <form onSubmit={handleVerify} className="space-y-4">
                {statusData && statusData.factors.length > 1 ? (
                  <div>
                    <label
                      htmlFor="factor"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Dispositivo
                    </label>
                    <select
                      id="factor"
                      value={selectedFactorId}
                      onChange={(e) => setSelectedFactorId(e.target.value)}
                      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      {statusData.factors.map((factor) => (
                        <option key={factor.id} value={factor.id}>
                          {factor.friendly_name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                <div>
                  <label
                    htmlFor="totp-code"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Codigo de 6 digitos do autenticador
                  </label>
                  <input
                    id="totp-code"
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                    placeholder="000000"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tracking-widest"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {submitting ? "Verificando..." : "Verificar codigo MFA"}
                </button>
              </form>
            ) : null}

            {statusData?.currentLevel === "aal2" ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                Sua sessao ja esta autenticada com MFA (<code>aal2</code>). Voce
                pode gerenciar a equipe em{" "}
                <Link href="/equipe" className="font-semibold underline">
                  /equipe
                </Link>
                .
              </div>
            ) : null}

            {errorMsg ? (
              <p
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {errorMsg}
              </p>
            ) : null}

            {successMsg ? (
              <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {successMsg}
              </p>
            ) : null}
          </div>
        )}
      </section>
    </main>
  );
}
