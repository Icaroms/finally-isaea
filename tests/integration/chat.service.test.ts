import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  createChatEntry,
  listChatByCaso,
  softDeleteChatEntry,
  updateChatFixada,
} from "@/modules/chat/service";

const TEST_META = {
  requestId: "33333333-3333-4333-8333-333333333333",
  userAgent: "vitest",
  enderecoIp: "127.0.0.1",
};

function createActor(
  papel: "admin" | "advogado" | "analista" | "estagiario" = "advogado"
) {
  return {
    id: "col-chat-1",
    auth_user_id: "auth-chat-1",
    nome_completo: "Colaborador Chat",
    email: "chat@escritorio.local",
    papel,
    status: "ativo" as const,
    criado_em: "2026-12-10T10:00:00Z",
    atualizado_em: "2026-12-10T10:00:00Z",
    criado_por: null,
    desativado_em: null,
    desativado_por: null,
  };
}

describe("chat service (timeline interna)", () => {
  it("lista atualizacoes do caso via RPC e exige colaborador ativo", async () => {
    const rpcSpy = vi.fn(async (fn: string) => {
      if (fn === "listar_atualizacoes_chat") {
        return {
          data: [
            {
              id: "msg-1",
              cliente_id: "cli-1",
              caso_id: "caso-1",
              mensagem: "Exigencia cumprida.",
              tipo_evento: "andamento_inss",
              fixada: true,
              criado_em: "2026-12-11T10:00:00Z",
              atualizado_em: "2026-12-11T10:00:00Z",
              criado_por: "col-chat-1",
              autor_nome: "Colaborador Chat",
              autor_papel: "advogado",
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "auth-chat-1" } },
          error: null,
        }),
      },
      rpc: rpcSpy,
      from: vi.fn((table: string) => {
        if (table === "colaboradores") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: createActor("advogado"),
                  error: null,
                }),
              })),
            })),
          };
        }
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  id: "caso-1",
                  cliente_id: "cli-1",
                  titulo: "Caso Teste",
                  especie_beneficio: "B31_auxilio_incapacidade",
                  esfera: "administrativo_inss",
                  status: "em_analise",
                  numero_beneficio: null,
                  protocolo_inss: null,
                  numero_processo: null,
                  der: null,
                  prazo_fatal: null,
                  responsavel_id: "col-chat-1",
                  criado_em: "2026-12-10T10:00:00Z",
                  atualizado_em: "2026-12-10T10:00:00Z",
                },
                error: null,
              }),
            })),
          })),
        };
      }),
    } as unknown as SupabaseClient;

    const list = await listChatByCaso(
      client,
      "caso-1",
      { limit: 50, offset: 0 },
      TEST_META
    );

    expect(list).toHaveLength(1);
    expect(rpcSpy).toHaveBeenCalledWith("listar_atualizacoes_chat", {
      p_cliente_id: "cli-1",
      p_caso_id: "caso-1",
      p_limit: 50,
      p_offset: 0,
    });
  });

  it("cria atualizacao interna e grava auditoria sem expor texto completo da mensagem", async () => {
    const rpcSpy = vi.fn().mockResolvedValue({ data: "log-1", error: null });

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "auth-chat-1" } },
          error: null,
        }),
      },
      rpc: rpcSpy,
      from: vi.fn((table: string) => {
        if (table === "colaboradores") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: createActor("estagiario"),
                  error: null,
                }),
              })),
            })),
          };
        }
        if (table === "casos_previdenciarios") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: "caso-1",
                    cliente_id: "cli-1",
                    titulo: "Caso Teste",
                    especie_beneficio: "B31_auxilio_incapacidade",
                    esfera: "administrativo_inss",
                    status: "em_analise",
                    numero_beneficio: null,
                    protocolo_inss: null,
                    numero_processo: null,
                    der: null,
                    prazo_fatal: null,
                    responsavel_id: "col-chat-1",
                    criado_em: "2026-12-10T10:00:00Z",
                    atualizado_em: "2026-12-10T10:00:00Z",
                  },
                  error: null,
                }),
              })),
            })),
          };
        }
        return {
          insert: vi.fn(() => ({
            select: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: {
                  id: "chat-1",
                  cliente_id: "cli-1",
                  caso_id: "caso-1",
                  mensagem: "Paciente trouxe laudo confidencial",
                  tipo_evento: "nota_interna",
                  fixada: false,
                  criado_em: "2026-12-11T10:00:00Z",
                  atualizado_em: "2026-12-11T10:00:00Z",
                  criado_por: "col-chat-1",
                },
                error: null,
              }),
            })),
          })),
        };
      }),
    } as unknown as SupabaseClient;

    const created = await createChatEntry(
      client,
      "caso-1",
      {
        mensagem: "Paciente trouxe laudo confidencial",
        tipo_evento: "nota_interna",
        fixada: true, // estagiario nao fixa
      },
      TEST_META
    );

    expect(created.fixada).toBe(false);
    expect(rpcSpy).toHaveBeenCalledWith(
      "registrar_auditoria",
      expect.objectContaining({
        p_acao: "criar_atualizacao_chat",
        p_sucesso: true,
        p_detalhes: {
          schema_version: 1,
          tipo_evento: "nota_interna",
          fixada: false,
          tamanho_mensagem: 34,
        },
      })
    );
  });

  it("bloqueia estagiario de fixar ou excluir mensagem e registra 403 em auditoria", async () => {
    const rpcSpy = vi.fn().mockResolvedValue({ data: "log-1", error: null });

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "auth-chat-1" } },
          error: null,
        }),
      },
      rpc: rpcSpy,
      from: vi.fn((table: string) => {
        if (table === "colaboradores") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: createActor("estagiario"),
                  error: null,
                }),
              })),
            })),
          };
        }
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              is: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: "chat-1",
                    cliente_id: "cli-1",
                    caso_id: "caso-1",
                    mensagem: "Texto",
                    tipo_evento: "nota_interna",
                    fixada: false,
                    criado_em: "2026-12-11T10:00:00Z",
                    atualizado_em: "2026-12-11T10:00:00Z",
                    criado_por: "col-chat-1",
                  },
                  error: null,
                }),
              })),
            })),
          })),
        };
      }),
    } as unknown as SupabaseClient;

    await expect(
      updateChatFixada(client, "chat-1", { fixada: true }, TEST_META)
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    await expect(
      softDeleteChatEntry(client, "chat-1", { motivo: "teste" }, TEST_META)
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    expect(rpcSpy).toHaveBeenCalledWith(
      "registrar_auditoria",
      expect.objectContaining({
        p_acao: "fixar_atualizacao_chat",
        p_sucesso: false,
      })
    );
  });
});
