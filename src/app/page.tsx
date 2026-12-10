import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center px-6 py-12">
      <section className="w-full rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <span className="inline-block rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
          Ambiente Restrito
        </span>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">
          Sistema de Gestao Previdenciaria
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Plataforma interna exclusiva para colaboradores ativos do escritorio.
          Novos acessos sao liberados somente por convite administrativo.
        </p>

        <div className="mt-6 flex items-center gap-3">
          <Link
            href="/login"
            className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800"
          >
            Acessar sistema
          </Link>
        </div>
      </section>
    </main>
  );
}
