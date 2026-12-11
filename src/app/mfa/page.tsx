"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";
import { AppShell } from "@/shared/ui/AppShell";
import {
  Alert,
  Badge,
  Button,
  Card,
  FieldLabel,
  Input,
  Select,
} from "@/shared/ui/primitives";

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
    <AppShell
      title="Seguranca e MFA"
      subtitle="Autenticacao em dois fatores (TOTP) e elevacao de sessao aal2"
    >
      <div className="mx-auto max-w-2xl space-y-6">
        <Card className="p-6 sm:p-8">
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">
              Autenticacao em Dois Fatores (MFA)
            </h2>
            <p className="text-sm text-[var(--text-muted)]">
              Operacoes administrativas exigem sessao verificada em nivel{" "}
              <code className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-xs text-[var(--text-primary)]">
                aal2
              </code>
              .
            </p>
          </div>

          {loading ? (
            <p className="mt-6 text-sm text-[var(--text-muted)]">
              Carregando status MFA...
            </p>
          ) : unauthenticated ? (
            <Alert tone="warning" className="mt-6">
              <p>Voce precisa fazer login antes de gerenciar ou validar MFA.</p>
              <Link
                href="/login"
                className="mt-3 inline-block rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--brand-primary-hover)]"
              >
                Ir para Login
              </Link>
            </Alert>
          ) : (
            <div className="mt-6 space-y-6">
              {statusData ? (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-4 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">
                      Nivel atual da sessao:
                    </span>
                    <Badge
                      tone={
                        statusData.currentLevel === "aal2"
                          ? "success"
                          : "warning"
                      }
                    >
                      {statusData.currentLevel ?? "desconhecido"}
                    </Badge>
                  </div>
                  <p className="mt-2 text-xs text-[var(--text-muted)]">
                    Fatores verificados: {statusData.factors.length}
                  </p>
                </div>
              ) : null}

              {statusData && statusData.factors.length === 0 && !enrollData ? (
                <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] p-4">
                  <p className="text-sm text-[var(--text-secondary)]">
                    Nenhum aplicativo autenticador configurado nesta conta.
                  </p>
                  <Button
                    type="button"
                    onClick={handleStartEnroll}
                    disabled={submitting}
                  >
                    {submitting ? "Preparando..." : "Ativar MFA (TOTP)"}
                  </Button>
                </div>
              ) : null}

              {enrollData ? (
                <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4">
                  <p className="text-xs font-medium text-[var(--text-primary)]">
                    1. Escaneie o QR Code no aplicativo autenticador (ou informe a
                    chave manual):
                  </p>
                  <div className="flex justify-center rounded-lg border border-slate-200 bg-white p-4">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={enrollData.qrCode}
                      alt="QR Code para configuracao MFA"
                      className="h-44 w-44"
                    />
                  </div>
                  <p className="break-all rounded-lg bg-[var(--surface-muted)] p-2.5 font-mono text-xs text-[var(--text-secondary)]">
                    Chave manual: {enrollData.secret}
                  </p>
                </div>
              ) : null}

              {selectedFactorId && statusData?.currentLevel !== "aal2" ? (
                <form onSubmit={handleVerify} className="space-y-4">
                  {statusData && statusData.factors.length > 1 ? (
                    <div>
                      <FieldLabel htmlFor="factor">Dispositivo</FieldLabel>
                      <Select
                        id="factor"
                        value={selectedFactorId}
                        onChange={(e) => setSelectedFactorId(e.target.value)}
                        className="mt-1"
                      >
                        {statusData.factors.map((factor) => (
                          <option key={factor.id} value={factor.id}>
                            {factor.friendly_name}
                          </option>
                        ))}
                      </Select>
                    </div>
                  ) : null}

                  <div>
                    <FieldLabel htmlFor="totp-code">
                      Codigo de 6 digitos do autenticador
                    </FieldLabel>
                    <Input
                      id="totp-code"
                      type="text"
                      inputMode="numeric"
                      pattern="\d{6}"
                      maxLength={6}
                      required
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                      placeholder="000000"
                      className="mt-1 font-mono tracking-widest"
                    />
                  </div>

                  <Button type="submit" disabled={submitting} className="w-full py-2.5">
                    {submitting ? "Verificando..." : "Verificar codigo MFA"}
                  </Button>
                </form>
              ) : null}

              {statusData?.currentLevel === "aal2" ? (
                <Alert tone="success">
                  Sua sessao ja esta autenticada com MFA (
                  <code className="font-mono font-semibold">aal2</code>). Voce
                  pode gerenciar a equipe em{" "}
                  <Link href="/equipe" className="font-semibold underline">
                    Equipe e Acessos
                  </Link>
                  .
                </Alert>
              ) : null}

              {errorMsg ? (
                <Alert tone="error" role="alert" className="text-xs">
                  {errorMsg}
                </Alert>
              ) : null}

              {successMsg ? (
                <Alert tone="success" className="text-xs">
                  {successMsg}
                </Alert>
              ) : null}
            </div>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
