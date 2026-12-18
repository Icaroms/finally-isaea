import type { SupabaseClient } from "@supabase/supabase-js";
import { insertChatRecord } from "@/modules/chat/repository";
import { recordDomainAudit, tryRecordDomainAudit } from "@/shared/audit";
import type { RequestMeta } from "@/shared/http";
import {
  AppServiceError,
  requireActiveColaborador,
} from "@/shared/service-error";
import type {
  CancelarAtendimentoInput,
  CreateAtendimentoInput,
  FinalizarAtendimentoInput,
  ListAtendimentosQuery,
  ListHistoricoAtendimentosQuery,
  RedirecionarAtendimentoInput,
} from "@/modules/atendimentos/schemas";
import {
  cancelarAtendimentoRpc,
  devolverAtendimentoFilaRpc,
  finalizarAtendimentoRpc,
  insertAtendimentoRecord,
  listAtendimentosDiaRpc,
  listHistoricoAtendimentosRpc,
  puxarAtendimentoRpc,
  redirecionarAtendimentoRpc,
  type AtendimentoDiaDTO,
  type AtendimentoHistoricoDTO,
  type AtendimentoInsertRow,
} from "@/modules/atendimentos/repository";

export async function listAtendimentosDia(
  supabase: SupabaseClient,
  query: ListAtendimentosQuery,
  meta: RequestMeta
): Promise<{ atendimentos: AtendimentoDiaDTO[]; server_now: string }> {
  await requireActiveColaborador(supabase, meta);

  const { data, error } = await listAtendimentosDiaRpc(supabase, {
    data: query.data ?? null,
    mesa: query.mesa ?? null,
  });

  if (error) {
    throw new AppServiceError(
      500,
      "ATENDIMENTOS_LIST_FAILED",
      "Falha ao consultar fila de atendimentos.",
      meta.requestId
    );
  }

  const serverNow = data[0]?.server_now ?? new Date().toISOString();
  return { atendimentos: data, server_now: serverNow };
}

export async function createAtendimentoRecepcao(
  supabase: SupabaseClient,
  input: CreateAtendimentoInput,
  meta: RequestMeta
): Promise<AtendimentoInsertRow> {
  const actor = await requireActiveColaborador(supabase, meta);

  // Encerra automaticamente pendencias de dias anteriores deste cliente antes do novo check-in
  await supabase.rpc("encerrar_atendimentos_anteriores_cliente", {
    p_cliente_id: input.cliente_id,
  });

  const { data, error, code } = await insertAtendimentoRecord(supabase, {
    cliente_id: input.cliente_id,
    mesa_destino: input.mesa_destino,
    beneficio_foco: input.beneficio_foco ?? null,
    observacao_recepcao: input.observacao_recepcao ?? null,
    prioridades: input.prioridades ?? [],
    recepcionista_id: actor.id,
    criado_por: actor.id,
  });

  if (error || !data) {
    const isDuplicateInQueue = code === "23505";

    await tryRecordDomainAudit(supabase, {
      acao: "criar_atendimento_recepcao",
      entidade: "atendimentos_recepcao",
      clienteId: input.cliente_id,
      sucesso: false,
      detalhes: {
        mesa_destino: input.mesa_destino,
        motivo: isDuplicateInQueue ? "ja_ativo_na_fila" : "erro_insercao",
      },
      enderecoIp: meta.enderecoIp,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    throw new AppServiceError(
      isDuplicateInQueue ? 409 : 400,
      isDuplicateInQueue
        ? "ATENDIMENTO_ALREADY_IN_QUEUE"
        : "ATENDIMENTO_CREATE_FAILED",
      isDuplicateInQueue
        ? "Este cliente ja esta aguardando ou em atendimento na fila."
        : "Nao foi possivel colocar o cliente na fila de atendimento.",
      meta.requestId
    );
  }

  if (data.observacao_recepcao) {
    await insertChatRecord(supabase, {
      cliente_id: data.cliente_id,
      caso_id: null,
      mensagem: data.observacao_recepcao,
      tipo_evento: "atendimento_cliente",
      tag_atendimento: "atendimento",
      fixada: false,
      criado_por: actor.id,
    });
  }

  await recordDomainAudit(supabase, {
    acao: "criar_atendimento_recepcao",
    entidade: "atendimentos_recepcao",
    entidadeId: data.id,
    clienteId: data.cliente_id,
    sucesso: true,
    detalhes: {
      mesa_destino: data.mesa_destino,
      beneficio_foco: data.beneficio_foco,
      visita_id: data.visita_id,
    },
    enderecoIp: meta.enderecoIp,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return data;
}

export async function puxarAtendimentoComercial(
  supabase: SupabaseClient,
  atendimentoId: string,
  meta: RequestMeta,
  atendenteId: string | null = null
) {
  await requireActiveColaborador(supabase, meta);

  const { data, error, code } = await puxarAtendimentoRpc(
    supabase,
    atendimentoId,
    atendenteId
  );

  if (error || !data) {
    const isNotFound = code === "P0002";
    const isConflict = code === "P0001";
    const isForbidden = code === "42501";

    if (isForbidden) {
      await tryRecordDomainAudit(supabase, {
        acao: "puxar_atendimento_comercial",
        entidade: "atendimentos_recepcao",
        entidadeId: atendimentoId,
        sucesso: false,
        detalhes: { motivo_erro: "permissao_insuficiente" },
        enderecoIp: meta.enderecoIp,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }

    throw new AppServiceError(
      isNotFound ? 404 : isConflict ? 409 : isForbidden ? 403 : 400,
      isNotFound
        ? "ATENDIMENTO_NOT_FOUND"
        : isConflict
          ? "ATENDIMENTO_CONFLICT"
          : "ATENDIMENTO_PULL_FAILED",
      isNotFound
        ? "Atendimento nao encontrado."
        : isConflict
          ? "Este cliente ja foi puxado por outro atendente ou encerrado."
          : "Nao foi possivel puxar o atendimento.",
      meta.requestId
    );
  }

  return data;
}

export async function finalizarAtendimentoComercial(
  supabase: SupabaseClient,
  atendimentoId: string,
  input: FinalizarAtendimentoInput,
  meta: RequestMeta
) {
  await requireActiveColaborador(supabase, meta);

  const { data, error, code } = await finalizarAtendimentoRpc(
    supabase,
    atendimentoId,
    input.resumo_atendimento ?? null,
    input.encaminhar_mesa ?? null,
    input.beneficios_avaliados ?? null,
    input.contrato_assinado ?? null,
    input.procuracao_assinada ?? null,
    input.etapa_desfecho ?? null,
    input.govbr_situacao ?? null,
    input.govbr_observacao ?? null
  );

  if (error || !data) {
    const isNotFound = code === "P0002";
    const isConflict = code === "P0001";
    const isForbidden = code === "42501";

    if (isForbidden) {
      await tryRecordDomainAudit(supabase, {
        acao: "finalizar_atendimento_comercial",
        entidade: "atendimentos_recepcao",
        entidadeId: atendimentoId,
        sucesso: false,
        detalhes: { motivo_erro: "permissao_insuficiente" },
        enderecoIp: meta.enderecoIp,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }

    throw new AppServiceError(
      isNotFound ? 404 : isConflict ? 409 : isForbidden ? 403 : 400,
      isNotFound
        ? "ATENDIMENTO_NOT_FOUND"
        : isConflict
          ? "ATENDIMENTO_INVALID_STATE"
          : isForbidden
            ? "FORBIDDEN"
            : "ATENDIMENTO_FINISH_FAILED",
      isNotFound
        ? "Atendimento nao encontrado."
        : isForbidden
          ? "Apenas o atendente responsavel ou admin pode finalizar este atendimento."
          : isConflict
            ? "Somente atendimentos em andamento podem ser finalizados."
            : "Nao foi possivel finalizar o atendimento.",
      meta.requestId
    );
  }

  return data;
}

export async function cancelarAtendimentoRecepcao(
  supabase: SupabaseClient,
  atendimentoId: string,
  input: CancelarAtendimentoInput,
  meta: RequestMeta
): Promise<{ ok: true }> {
  await requireActiveColaborador(supabase, meta);

  const { error, code } = await cancelarAtendimentoRpc(
    supabase,
    atendimentoId,
    input.motivo
  );

  if (error) {
    const isNotFound = code === "P0002";
    const isConflict = code === "P0001";
    const isForbidden = code === "42501";

    if (isForbidden) {
      await tryRecordDomainAudit(supabase, {
        acao: "cancelar_atendimento_recepcao",
        entidade: "atendimentos_recepcao",
        entidadeId: atendimentoId,
        sucesso: false,
        detalhes: { motivo_erro: "permissao_insuficiente" },
        enderecoIp: meta.enderecoIp,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }

    throw new AppServiceError(
      isNotFound ? 404 : isConflict ? 409 : isForbidden ? 403 : 400,
      isNotFound
        ? "ATENDIMENTO_NOT_FOUND"
        : isConflict
          ? "ATENDIMENTO_INVALID_STATE"
          : isForbidden
            ? "FORBIDDEN"
            : "ATENDIMENTO_CANCEL_FAILED",
      isNotFound
        ? "Atendimento nao encontrado."
        : isForbidden
          ? "Apenas o atendente responsavel ou admin pode cancelar um atendimento em andamento."
          : isConflict
            ? "Este atendimento ja foi encerrado."
            : "Nao foi possivel cancelar o atendimento.",
      meta.requestId
    );
  }

  return { ok: true };
}

export async function redirecionarAtendimentoAguardando(
  supabase: SupabaseClient,
  atendimentoId: string,
  input: RedirecionarAtendimentoInput,
  meta: RequestMeta
) {
  await requireActiveColaborador(supabase, meta);

  const { data, error, code } = await redirecionarAtendimentoRpc(
    supabase,
    atendimentoId,
    input.mesa_destino,
    input.atendente_alvo_id ?? null
  );

  if (error || !data) {
    const isNotFound = code === "P0002";
    const isConflict = code === "P0001";
    const isForbidden = code === "42501";

    throw new AppServiceError(
      isNotFound ? 404 : isConflict ? 409 : isForbidden ? 403 : 400,
      isNotFound
        ? "ATENDIMENTO_NOT_FOUND"
        : isConflict
          ? "ATENDIMENTO_CONFLICT"
          : "ATENDIMENTO_REDIRECT_FAILED",
      isNotFound
        ? "Atendimento nao encontrado."
        : isConflict
          ? "Este cliente ja foi puxado ou encerrado e nao pode ser redirecionado."
          : error ?? "Nao foi possivel redirecionar o atendimento.",
      meta.requestId
    );
  }

  return data;
}

export async function devolverAtendimentoParaFila(
  supabase: SupabaseClient,
  atendimentoId: string,
  meta: RequestMeta
) {
  await requireActiveColaborador(supabase, meta);

  const { data, error, code } = await devolverAtendimentoFilaRpc(
    supabase,
    atendimentoId
  );

  if (error || !data) {
    const isNotFound = code === "P0002";
    const isConflict = code === "P0001";
    const isForbidden = code === "42501";

    throw new AppServiceError(
      isNotFound ? 404 : isConflict ? 409 : isForbidden ? 403 : 400,
      isNotFound
        ? "ATENDIMENTO_NOT_FOUND"
        : isConflict
          ? "ATENDIMENTO_INVALID_STATE"
          : isForbidden
            ? "FORBIDDEN"
            : "ATENDIMENTO_RETURN_FAILED",
      isNotFound
        ? "Atendimento nao encontrado."
        : isForbidden
          ? "Apenas o atendente responsavel ou administrador pode devolver este atendimento para a fila."
          : isConflict
            ? "Somente atendimentos em andamento podem voltar para a fila."
            : "Nao foi possivel devolver o atendimento para a fila.",
      meta.requestId
    );
  }

  return data;
}

export async function listHistoricoAtendimentos(
  supabase: SupabaseClient,
  query: ListHistoricoAtendimentosQuery,
  meta: RequestMeta
): Promise<{ atendimentos: AtendimentoHistoricoDTO[] }> {
  await requireActiveColaborador(supabase, meta);

  const { data, error } = await listHistoricoAtendimentosRpc(supabase, {
    q: query.q ?? null,
    mesa: query.mesa ?? null,
    etapa: query.etapa ?? null,
    atendente_id: query.atendente_id ?? null,
    periodo: query.periodo ?? "7dias",
    limit: query.limit ?? 100,
    offset: query.offset ?? 0,
  });

  if (error) {
    throw new AppServiceError(
      500,
      "HISTORICO_LIST_FAILED",
      "Falha ao consultar historico de atendimentos.",
      meta.requestId
    );
  }

  return { atendimentos: data };
}
