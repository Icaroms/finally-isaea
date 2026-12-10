import type { SupabaseClient } from "@supabase/supabase-js";

export interface DomainAuditParams {
  acao: string;
  entidade: string;
  entidadeId?: string | null;
  clienteId?: string | null;
  casoId?: string | null;
  sucesso: boolean;
  detalhes?: Record<string, unknown>;
  enderecoIp?: string | null;
  userAgent?: string | null;
  requestId: string;
}

export async function recordDomainAudit(
  supabase: SupabaseClient,
  params: DomainAuditParams
): Promise<void> {
  const { error } = await supabase.rpc("registrar_auditoria", {
    p_acao: params.acao,
    p_entidade: params.entidade,
    p_entidade_id: params.entidadeId ?? null,
    p_cliente_id: params.clienteId ?? null,
    p_caso_id: params.casoId ?? null,
    p_sucesso: params.sucesso,
    p_detalhes: {
      schema_version: 1,
      ...(params.detalhes ?? {}),
    },
    p_endereco_ip: params.enderecoIp ?? null,
    p_user_agent: params.userAgent ?? null,
    p_request_id: params.requestId,
  });

  if (error) {
    console.error("Falha ao registrar auditoria", {
      request_id: params.requestId,
      acao: params.acao,
      code: error.code,
    });
    throw new Error(`Audit logging failed (${params.acao})`);
  }
}

export async function tryRecordDomainAudit(
  supabase: SupabaseClient,
  params: DomainAuditParams
): Promise<void> {
  try {
    await recordDomainAudit(supabase, params);
  } catch {
    // Em fluxos de erro de negocio, preserva o status HTTP original (403/409/400)
  }
}
