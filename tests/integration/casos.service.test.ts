import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { createCliente, softDeleteCliente } from "@/modules/clientes/service";
import { createCaso, listCasos, softDeleteCaso } from "@/modules/casos/service";
import { createPrazo, softDeletePrazo } from "@/modules/prazos/service";

const TEST_META = {
  requestId: "22222222-2222-4222-8222-222222222222",
  userAgent: "vitest",
  enderecoIp: "127.0.0.1",
};

function createActor(papel: "admin" | "advogado" | "estagiario" = "advogado") {
  return {
    id: "col-actor",
    auth_user_id: "auth-actor",
    nome_completo: "Colaborador Teste",
    email: "colaborador@escritorio.local",
    papel,
    status: "ativo" as const,
    criado_em: "2026-12-10T10:00:00Z",
    atualizado_em: "2026-12-10T10:00:00Z",
    criado_por: null,
    desativado_em: null,
    desativado_por: null,
  };
}

describe("clientes, casos e prazos services", () => {
  it("retorna 409 CPF_ALREADY_EXISTS e audita falha em CPF duplicado", async () => {
    const rpcSpy = vi.fn().mockResolvedValue({ data: "log-id", error: null });
    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "auth-actor" } },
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
          insert: vi.fn(() => ({
            select: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: null,
                error: { message: "duplicate key", code: "23505" },
              }),
            })),
          })),
        };
      }),
    } as unknown as SupabaseClient;

    await expect(
      createCliente(
        client,
        {
          nome_completo: "Segurado Duplicado",
          cpf: "11144477735",
        },
        TEST_META
      )
    ).rejects.toMatchObject({
      status: 409,
      code: "CPF_ALREADY_EXISTS",
    });

    expect(rpcSpy).toHaveBeenCalledWith(
      "registrar_auditoria",
      expect.objectContaining({
        p_acao: "criar_cliente",
        p_sucesso: false,
      })
    );
  });

  it("impede estagiario de executar softDeleteCliente, softDeleteCaso ou softDeletePrazo", async () => {
    const rpcSpy = vi.fn().mockResolvedValue({ data: "log-id", error: null });
    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "auth-actor" } },
          error: null,
        }),
      },
      rpc: rpcSpy,
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: createActor("estagiario"),
              error: null,
            }),
          })),
        })),
      })),
    } as unknown as SupabaseClient;

    await expect(
      softDeleteCliente(
        client,
        "cli-1",
        { motivo: "Tentativa indevida" },
        TEST_META
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    await expect(
      softDeleteCaso(
        client,
        "caso-1",
        { motivo: "Tentativa indevida" },
        TEST_META
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    await expect(
      softDeletePrazo(
        client,
        "prazo-1",
        { motivo: "Tentativa indevida" },
        TEST_META
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("mapeia ERRCODE P0002 para 404 NOT_FOUND na exclusao de caso", async () => {
    const rpcSpy = vi.fn((fnName: string) => {
      if (fnName === "soft_delete_caso") {
        return Promise.resolve({
          error: { message: "caso nao encontrado", code: "P0002" },
        });
      }
      return Promise.resolve({ data: "log-id", error: null });
    });

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "auth-actor" } },
          error: null,
        }),
      },
      rpc: rpcSpy,
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: createActor("advogado"),
              error: null,
            }),
          })),
        })),
      })),
    } as unknown as SupabaseClient;

    await expect(
      softDeleteCaso(client, "caso-inexistente", { motivo: "Limpeza" }, TEST_META)
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("lista casos via buscar_casos_operacionais e cria caso com CPF mascarado", async () => {
    const operationalRow = {
      id: "caso-1",
      cliente_id: "cli-1",
      cliente_nome: "Maria Segurada",
      cliente_cpf_mascarado: "***.444.777-**",
      titulo: "Auxilio Incapacidade",
      especie_beneficio: "B31_auxilio_incapacidade",
      esfera: "administrativo_inss",
      status: "triagem",
      numero_beneficio: "1234567890",
      protocolo_inss: null,
      numero_processo: null,
      der: "2026-12-01",
      prazo_fatal: "2026-12-20",
      responsavel_id: "col-actor",
      responsavel_nome: "Advogada Responsavel",
      responsavel_status: "ativo",
      criado_em: "2026-12-10T10:00:00Z",
      atualizado_em: "2026-12-10T10:00:00Z",
    };

    const casoInsertRow = {
      id: "caso-1",
      cliente_id: "cli-1",
      titulo: "Auxilio Incapacidade",
      especie_beneficio: "B31_auxilio_incapacidade",
      esfera: "administrativo_inss",
      status: "triagem",
      numero_beneficio: "1234567890",
      protocolo_inss: null,
      numero_processo: null,
      der: "2026-12-01",
      prazo_fatal: "2026-12-20",
      responsavel_id: "col-actor",
      criado_em: "2026-12-10T10:00:00Z",
      atualizado_em: "2026-12-10T10:00:00Z",
      clientes: {
        id: "cli-1",
        nome_completo: "Maria Segurada",
        cpf_mascarado: "***.444.777-**",
      },
    };

    const rpcSpy = vi.fn((fnName: string) => {
      if (fnName === "buscar_casos_operacionais") {
        return Promise.resolve({ data: [operationalRow], error: null });
      }
      if (fnName === "listar_colaboradores_ativos_resumo") {
        return Promise.resolve({
          data: [
            {
              id: "col-actor",
              nome_completo: "Advogada Responsavel",
              papel: "advogado",
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: "log-id", error: null });
    });

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "auth-actor" } },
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
        if (table === "clientes") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: "cli-1",
                    nome_completo: "Maria Segurada",
                    cpf_mascarado: "***.444.777-**",
                    data_nascimento: null,
                    telefone: null,
                    email: null,
                    observacoes_gerais: null,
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
                data: casoInsertRow,
                error: null,
              }),
            })),
          })),
        };
      }),
    } as unknown as SupabaseClient;

    const list = await listCasos(client, { q: "111.444.777-35" }, TEST_META);
    expect(list).toHaveLength(1);
    expect(list[0].cliente_cpf_mascarado).toBe("***.444.777-**");
    expect(list[0].responsavel_nome).toBe("Advogada Responsavel");
    expect(rpcSpy).toHaveBeenCalledWith(
      "registrar_auditoria",
      expect.objectContaining({
        p_acao: "consultar_casos_por_cpf",
        p_sucesso: true,
      })
    );

    const created = await createCaso(
      client,
      {
        cliente_id: "11111111-1111-4111-8111-111111111111",
        titulo: "Auxilio Incapacidade",
        especie_beneficio: "B31_auxilio_incapacidade",
        esfera: "administrativo_inss",
        status: "triagem",
      },
      TEST_META
    );

    expect(created.cliente_cpf_mascarado).toBe("***.444.777-**");
    expect(rpcSpy).toHaveBeenCalledWith(
      "registrar_auditoria",
      expect.objectContaining({
        p_acao: "criar_caso",
        p_caso_id: "caso-1",
        p_sucesso: true,
      })
    );
  });

  it("cria prazo e registra auditoria sem depender de sync manual no cliente TS", async () => {
    const rpcSpy = vi.fn().mockResolvedValue({ data: "log-id", error: null });

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "auth-actor" } },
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
        if (table === "casos_previdenciarios") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: "caso-1",
                    cliente_id: "cli-1",
                    responsavel_id: "col-actor",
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
                  id: "prazo-1",
                  caso_id: "caso-1",
                  cliente_id: "cli-1",
                  tipo: "exigencia_inss",
                  titulo: "Cumprir exigencia",
                  descricao: null,
                  data_limite: "2026-12-25",
                  status: "pendente",
                  responsavel_id: "col-actor",
                  concluido_em: null,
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

    const created = await createPrazo(
      client,
      "caso-1",
      {
        tipo: "exigencia_inss",
        titulo: "Cumprir exigencia",
        data_limite: "2026-12-25",
      },
      TEST_META
    );

    expect(created.id).toBe("prazo-1");
    expect(rpcSpy).toHaveBeenCalledWith(
      "registrar_auditoria",
      expect.objectContaining({
        p_acao: "criar_prazo",
        p_caso_id: "caso-1",
        p_sucesso: true,
      })
    );
  });
});
