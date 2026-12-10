"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { fetchJsonSafe } from "@/shared/fetch-json";

type Papel = "admin" | "advogado" | "analista" | "atendimento" | "estagiario";

interface ColaboradorItem {
  id: string;
  nome_completo: string;
  email: string;
  papel: Papel;
  status: "ativo" | "inativo";
  criado_em: string;
  desativado_em: string | null;
}

interface ApiErrorPayload {
  error?: string;
  code?: string;
  request_id?: string;
}

const PAPEIS: Papel[] = [
  "admin",
  "advogado",
  "analista",
  "atendimento",
  "estagiario",
];

function formatApiError(
  fallback: string,
  payload: ApiErrorPayload | null
): string {
  const base = payload?.error ?? fallback;
  return payload?.request_id
    ? `${base} (Protocolo: ${payload.request_id})`
    : base;
}

async function queryEquipe(): Promise<
  | {
      kind: "error";
      errorState: {
        status: number;
        code?: string;
        message: string;
        requestId?: string;
      };
    }
  | { kind: "ok"; colaboradores: ColaboradorItem[] }
> {
  try {
    const res = await fetchJsonSafe<
      ApiErrorPayload & { colaboradores?: ColaboradorItem[] }
    >("/api/colaboradores", {
      method: "GET",
      cache: "no-store",
    });

    if (!res.ok || !res.data?.colaboradores) {
      return {
        kind: "error",
        errorState: {
          status: res.status,
          code: res.data?.code,
          message: res.data?.error ?? "Falha ao carregar equipe.",
          requestId: res.data?.request_id,
        },
      };
    }

    return { kind: "ok", colaboradores: res.data.colaboradores };
  } catch {
    return {
      kind: "error",
      errorState: {
        status: 500,
        message: "Erro de comunicacao ao consultar equipe.",
      },
    };
  }
}

export default function EquipePage() {
  const [colaboradores, setColaboradores] = useState<ColaboradorItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<{
    status: number;
    code?: string;
    message: string;
    requestId?: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "info" | "warning" | "error";
    text: string;
  } | null>(null);

  const [inviteNome, setInviteNome] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [invitePapel, setInvitePapel] = useState<Papel>("analista");
  const [inviting, setInviting] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const [offboardTarget, setOffboardTarget] =
    useState<ColaboradorItem | null>(null);
  const [offboardMotivo, setOffboardMotivo] = useState("");
  const [offboarding, setOffboarding] = useState(false);

  const loadEquipe = useCallback(async () => {
    setLoading(true);
    setErrorState(null);
    const result = await queryEquipe();
    if (result.kind === "error") {
      setErrorState(result.errorState);
      setColaboradores([]);
    } else {
      setErrorState(null);
      setColaboradores(result.colaboradores);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void queryEquipe().then((result) => {
      if (!active) return;
      if (result.kind === "error") {
        setErrorState(result.errorState);
        setColaboradores([]);
      } else {
        setErrorState(null);
        setColaboradores(result.colaboradores);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInviting(true);
    setFeedback(null);
    setErrorState(null);

    try {
      const res = await fetchJsonSafe<
        ApiErrorPayload & { colaborador?: ColaboradorItem }
      >("/api/colaboradores/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome_completo: inviteNome,
          email: inviteEmail,
          papel: invitePapel,
        }),
      });

      if (!res.ok) {
        setFeedback({
          tone: "error",
          text: formatApiError("Erro ao enviar convite.", res.data),
        });
        return;
      }

      const emailSent = res.data?.colaborador?.email ?? inviteEmail;
      setInviteNome("");
      setInviteEmail("");
      setInvitePapel("analista");
      setFeedback({
        tone: "info",
        text: `Convite enviado para ${emailSent}.`,
      });
      await loadEquipe();
    } catch {
      setFeedback({
        tone: "error",
        text: "Falha de comunicacao ao enviar convite.",
      });
    } finally {
      setInviting(false);
    }
  }

  async function handlePapelChange(id: string, novoPapel: Papel) {
    setUpdatingId(id);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<ApiErrorPayload>(
        `/api/colaboradores/${id}/papel`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ papel: novoPapel }),
        }
      );

      if (!res.ok) {
        setFeedback({
          tone: "error",
          text: formatApiError("Nao foi possivel alterar papel.", res.data),
        });
        return;
      }

      setFeedback({ tone: "info", text: "Papel atualizado com sucesso." });
      await loadEquipe();
    } catch {
      setFeedback({
        tone: "error",
        text: "Erro de rede ao atualizar papel.",
      });
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleConfirmOffboard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!offboardTarget) return;

    setOffboarding(true);
    setFeedback(null);
    try {
      const res = await fetchJsonSafe<
        ApiErrorPayload & { sessoesRevogadas?: boolean }
      >(`/api/colaboradores/${offboardTarget.id}/offboard`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ motivo: offboardMotivo }),
      });

      if (!res.ok) {
        setFeedback({
          tone: "error",
          text: formatApiError("Falha no desligamento.", res.data),
        });
        return;
      }

      if (res.data?.sessoesRevogadas === false) {
        setFeedback({
          tone: "warning",
          text: `Colaborador ${offboardTarget.nome_completo} inativado no banco (acesso bloqueado via RLS), mas a revogacao no Auth falhou. Verifique a chave administrativa.`,
        });
      } else {
        setFeedback({
          tone: "info",
          text: `Colaborador ${offboardTarget.nome_completo} inativado e sessoes revogadas imediatamente.`,
        });
      }

      setOffboardTarget(null);
      setOffboardMotivo("");
      await loadEquipe();
    } catch {
      setFeedback({
        tone: "error",
        text: "Erro de comunicacao ao desligar colaborador.",
      });
    } finally {
      setOffboarding(false);
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Gestao da Equipe
          </h1>
          <p className="text-sm text-slate-600">
            Convite corporativo, definicao de papeis e desligamento imediato
            (offboarding).
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs font-medium">
          <Link
            href="/casos"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-700 hover:bg-slate-50"
          >
            Casos
          </Link>
          <Link
            href="/mfa"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-700 hover:bg-slate-50"
          >
            MFA (aal2)
          </Link>
          <Link
            href="/login"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-700 hover:bg-slate-50"
          >
            Sessao / Login
          </Link>
        </div>
      </header>

      {loading ? (
        <p className="mt-8 text-sm text-slate-500">Carregando equipe...</p>
      ) : errorState ? (
        <section className="mt-8 rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
          <h2 className="font-semibold">Acesso bloqueado ({errorState.status})</h2>
          <p className="mt-1">{errorState.message}</p>
          {errorState.requestId ? (
            <p className="mt-1 font-mono text-xs text-amber-800">
              Protocolo: {errorState.requestId}
            </p>
          ) : null}
          <div className="mt-4 flex gap-3">
            {errorState.status === 401 ? (
              <Link
                href="/login"
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white"
              >
                Fazer Login
              </Link>
            ) : null}
            {errorState.code === "MFA_REQUIRED" ? (
              <Link
                href="/mfa"
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white"
              >
                Verificar MFA (aal2)
              </Link>
            ) : null}
          </div>
        </section>
      ) : (
        <div className="mt-8 space-y-8">
          {feedback ? (
            <p
              className={`rounded-lg border px-4 py-3 text-sm shadow-sm ${
                feedback.tone === "error"
                  ? "border-red-200 bg-red-50 text-red-800"
                  : feedback.tone === "warning"
                    ? "border-amber-200 bg-amber-50 text-amber-900"
                    : "border-slate-200 bg-white text-slate-800"
              }`}
            >
              {feedback.text}
            </p>
          ) : null}

          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">
              Convidar novo colaborador
            </h2>
            <form
              onSubmit={handleInvite}
              className="mt-4 grid gap-4 sm:grid-cols-4"
            >
              <input
                type="text"
                required
                minLength={3}
                value={inviteNome}
                onChange={(e) => setInviteNome(e.target.value)}
                placeholder="Nome completo"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="email@escritorio.com.br"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={invitePapel}
                onChange={(e) => setInvitePapel(e.target.value as Papel)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {PAPEIS.map((papel) => (
                  <option key={papel} value={papel}>
                    {papel}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={inviting}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {inviting ? "Enviando..." : "Enviar convite"}
              </button>
            </form>
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-3">Colaborador</th>
                  <th className="px-4 py-3">E-mail</th>
                  <th className="px-4 py-3">Papel</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Acoes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {colaboradores.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {item.nome_completo}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{item.email}</td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Papel de ${item.nome_completo}`}
                        value={item.papel}
                        disabled={
                          item.status !== "ativo" || updatingId === item.id
                        }
                        onChange={(e) =>
                          void handlePapelChange(
                            item.id,
                            e.target.value as Papel
                          )
                        }
                        className="rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-100"
                      >
                        {PAPEIS.map((papel) => (
                          <option key={papel} value={papel}>
                            {papel}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                          item.status === "ativo"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-200 text-slate-700"
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {item.status === "ativo" ? (
                        <button
                          type="button"
                          onClick={() => {
                            setOffboardTarget(item);
                            setOffboardMotivo("");
                          }}
                          className="rounded border border-red-300 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          Desligar
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">
                          Desligado em{" "}
                          {item.desativado_em
                            ? new Date(item.desativado_em).toLocaleDateString(
                                "pt-BR"
                              )
                            : "-"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {offboardTarget ? (
            <section className="rounded-xl border border-red-200 bg-red-50 p-6">
              <h3 className="text-base font-semibold text-red-900">
                Confirmar desligamento imediato: {offboardTarget.nome_completo}
              </h3>
              <p className="mt-1 text-xs text-red-800">
                O colaborador perdera imediatamente o acesso via RLS e suas
                sessoes ativas serao revogadas.
              </p>
              <form onSubmit={handleConfirmOffboard} className="mt-4 space-y-3">
                <input
                  type="text"
                  required
                  minLength={3}
                  value={offboardMotivo}
                  onChange={(e) => setOffboardMotivo(e.target.value)}
                  placeholder="Motivo obrigatorio do desligamento (ex.: encerramento de contrato)"
                  className="block w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm"
                />
                <div className="flex gap-3">
                  <button
                    type="submit"
                    disabled={offboarding}
                    className="rounded-lg bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-60"
                  >
                    {offboarding
                      ? "Desligando..."
                      : "Confirmar desligamento imediato"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOffboardTarget(null)}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            </section>
          ) : null}
        </div>
      )}
    </main>
  );
}
