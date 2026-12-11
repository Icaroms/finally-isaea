import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const hours = Number(process.env.PENDING_EXPIRY_HOURS ?? "24");

if (!url || !serviceRoleKey) {
  console.error(
    "Defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no ambiente."
  );
  process.exit(1);
}

if (!Number.isFinite(hours) || hours < 1) {
  console.error("PENDING_EXPIRY_HOURS invalido.");
  process.exit(1);
}

const adminClient = createClient(url, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const cutoffIso = new Date(Date.now() - hours * 3600 * 1000).toISOString();

  const { data: expiredDocs, error: selectError } = await adminClient
    .from("anexos_documentos")
    .select("id, bucket_nome, chave_arquivo, cliente_id, caso_id, criado_em")
    .eq("status_upload", "pendente")
    .eq("provedor", "supabase")
    .is("excluido_em", null)
    .lt("criado_em", cutoffIso)
    .limit(100);

  if (selectError) {
    throw new Error(
      `Falha ao consultar uploads pendentes expirados: ${selectError.message}`
    );
  }

  if (!expiredDocs || expiredDocs.length === 0) {
    console.log("Nenhum upload pendente expirado encontrado.");
    return;
  }

  let purgedCount = 0;

  for (const doc of expiredDocs) {
    const { error: removeError } = await adminClient.storage
      .from(doc.bucket_nome)
      .remove([doc.chave_arquivo]);

    if (
      removeError &&
      !removeError.message.toLowerCase().includes("not found")
    ) {
      console.error(
        `Falha ao remover objeto orfao ${doc.id}: ${removeError.message}`
      );
      continue;
    }

    const { error: deleteRowError } = await adminClient
      .from("anexos_documentos")
      .delete()
      .eq("id", doc.id)
      .eq("status_upload", "pendente");

    if (deleteRowError) {
      console.error(
        `Falha ao expurgar registro pendente ${doc.id}: ${deleteRowError.message}`
      );
      continue;
    }

    await adminClient.from("logs_auditoria").insert({
      colaborador_id: null,
      papel_no_momento: "sistema",
      acao: "expurgo_upload_pendente_expirado",
      entidade: "anexos_documentos",
      entidade_id: doc.id,
      cliente_id: doc.cliente_id,
      caso_id: doc.caso_id,
      sucesso: true,
      detalhes: { schema_version: 1, cutoff_iso: cutoffIso },
    });

    purgedCount++;
  }

  console.log(`Expurgo concluido: ${purgedCount} uploads pendentes removidos.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
