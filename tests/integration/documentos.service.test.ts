import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  confirmDocumentUpload,
  initDocumentUpload,
  issueDocumentAccessUrl,
} from "@/modules/documentos/service";

const TEST_META = {
  requestId: "44444444-4444-4444-8444-444444444444",
  userAgent: "vitest",
  enderecoIp: "127.0.0.1",
};

const CLIENTE_ID = "11111111-1111-4111-8111-111111111111";
const CASO_ID = "22222222-2222-4222-8222-222222222222";
const VALID_SHA = "b".repeat(64);

function createActor(
  id = "col-doc-1",
  papel: "admin" | "advogado" | "estagiario" = "advogado"
) {
  return {
    id,
    auth_user_id: `auth-${id}`,
    nome_completo: "Colaborador Docs",
    email: "docs@escritorio.local",
    papel,
    status: "ativo" as const,
    criado_em: "2026-12-10T10:00:00Z",
    atualizado_em: "2026-12-10T10:00:00Z",
    criado_por: null,
    desativado_em: null,
    desativado_por: null,
  };
}

function collectFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...collectFiles(full));
    } else if (full.endsWith(".ts") || full.endsWith(".tsx")) {
      files.push(full);
    }
  }
  return files;
}

describe("documentos service e fronteiras de seguranca", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("inicia upload com chave anonima (sem PII) e retorna URL assinada curta", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://exemplo.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_teste";

    let insertedKey = "";
    const rpcSpy = vi.fn().mockResolvedValue({ data: "log-1", error: null });

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "auth-col-doc-1" } },
          error: null,
        }),
      },
      rpc: rpcSpy,
      storage: {
        from: vi.fn(() => ({
          createSignedUploadUrl: vi.fn().mockResolvedValue({
            data: {
              signedUrl:
                "https://exemplo.supabase.co/storage/v1/object/upload/sign/documentos-privados/key?token=abc",
              path: "key",
              token: "abc",
            },
            error: null,
          }),
        })),
      },
      from: vi.fn((table: string) => {
        if (table === "colaboradores") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: createActor("col-doc-1", "advogado"),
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
                    id: CASO_ID,
                    cliente_id: CLIENTE_ID,
                    titulo: "Auxilio Doenca",
                    especie_beneficio: "B31_auxilio_incapacidade",
                    esfera: "administrativo_inss",
                    status: "em_analise",
                    numero_beneficio: null,
                    protocolo_inss: null,
                    numero_processo: null,
                    der: null,
                    prazo_fatal: null,
                    responsavel_id: "col-doc-1",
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
          insert: vi.fn((payload: { chave_arquivo: string }) => {
            insertedKey = payload.chave_arquivo;
            return {
              select: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: "doc-1",
                    cliente_id: CLIENTE_ID,
                    caso_id: CASO_ID,
                    atualizacao_id: null,
                    provedor: "supabase",
                    bucket_nome: "documentos-privados",
                    chave_arquivo: payload.chave_arquivo,
                    nome_original: "cnis_joao_silva.pdf",
                    categoria_documento: "cnis",
                    mime_type: "application/pdf",
                    tamanho_bytes: 1234,
                    sha256_hash: VALID_SHA,
                    status_upload: "pendente",
                    enviado_por: "col-doc-1",
                    criado_em: "2026-12-11T10:00:00Z",
                    atualizado_em: "2026-12-11T10:00:00Z",
                  },
                  error: null,
                }),
              })),
            };
          }),
        };
      }),
    } as unknown as SupabaseClient;

    const result = await initDocumentUpload(
      client,
      {
        caso_id: CASO_ID,
        cliente_id: CLIENTE_ID,
        nome_original: "cnis_joao_silva.pdf",
        categoria_documento: "cnis",
        mime_type: "application/pdf",
        tamanho_bytes: 1234,
        sha256_hash: VALID_SHA,
      },
      TEST_META
    );

    expect(insertedKey).toMatch(
      new RegExp(`^clientes/${CLIENTE_ID}/[0-9a-f-]{36}\\.pdf$`)
    );
    expect(insertedKey).not.toContain("joao");
    expect(result.upload.method).toBe("PUT");
    expect(rpcSpy).toHaveBeenCalledWith(
      "registrar_auditoria",
      expect.objectContaining({
        p_acao: "iniciar_upload_documento",
        p_sucesso: true,
      })
    );
  });

  it("remove objeto e coloca em quarentena se magic bytes falharem no /confirm", async () => {
    const removeSpy = vi.fn().mockResolvedValue({ data: [], error: null });
    const rpcSpy = vi.fn().mockResolvedValue({ data: null, error: null });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(new TextEncoder().encode("<html>nao e pdf</html>"), {
        status: 206,
        headers: {
          "Content-Range": "bytes 0-15/23",
        },
      })
    ) as unknown as typeof fetch;

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "auth-col-doc-1" } },
          error: null,
        }),
      },
      rpc: rpcSpy,
      storage: {
        from: vi.fn(() => ({
          createSignedUrl: vi.fn().mockResolvedValue({
            data: { signedUrl: "https://exemplo.supabase.co/signed-read" },
            error: null,
          }),
          remove: removeSpy,
        })),
      },
      from: vi.fn((table: string) => {
        if (table === "colaboradores") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: createActor("col-doc-1", "advogado"),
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
                    id: "doc-bad",
                    cliente_id: CLIENTE_ID,
                    caso_id: CASO_ID,
                    atualizacao_id: null,
                    provedor: "supabase",
                    bucket_nome: "documentos-privados",
                    chave_arquivo: `clientes/${CLIENTE_ID}/33333333-3333-4333-8333-333333333333.pdf`,
                    nome_original: "falso.pdf",
                    categoria_documento: "outro",
                    mime_type: "application/pdf",
                    tamanho_bytes: 23,
                    sha256_hash: VALID_SHA,
                    status_upload: "pendente",
                    enviado_por: "col-doc-1",
                    criado_em: "2026-12-11T10:00:00Z",
                    atualizado_em: "2026-12-11T10:00:00Z",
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
      confirmDocumentUpload(client, "doc-bad", TEST_META)
    ).rejects.toMatchObject({
      status: 422,
      code: "INVALID_UPLOAD_BINARY",
    });

    expect(removeSpy).toHaveBeenCalledTimes(1);
    expect(rpcSpy).toHaveBeenCalledWith("quarentenar_upload_documento", {
      p_documento_id: "doc-bad",
      p_motivo:
        "assinatura_binaria_incompativel_com_mime_type|storage_cleanup_ok",
    });
  });

  it("emite signed GET curta e obriga gravacao em logs_auditoria", async () => {
    const rpcSpy = vi.fn().mockResolvedValue({ data: "log-1", error: null });

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "auth-col-access" } },
          error: null,
        }),
      },
      rpc: rpcSpy,
      storage: {
        from: vi.fn(() => ({
          createSignedUrl: vi.fn().mockResolvedValue({
            data: { signedUrl: "https://exemplo.supabase.co/signed-view" },
            error: null,
          }),
        })),
      },
      from: vi.fn((table: string) => {
        if (table === "colaboradores") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: createActor("col-access", "advogado"),
                  error: null,
                }),
              })),
            })),
          };
        }
        if (table === "anexos_documentos") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                is: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: {
                      id: "doc-ok",
                      cliente_id: CLIENTE_ID,
                      caso_id: CASO_ID,
                      atualizacao_id: null,
                      provedor: "supabase",
                      bucket_nome: "documentos-privados",
                      chave_arquivo: `clientes/${CLIENTE_ID}/44444444-4444-4444-8444-444444444444.pdf`,
                      nome_original: "cnis.pdf",
                      categoria_documento: "cnis",
                      mime_type: "application/pdf",
                      tamanho_bytes: 500,
                      sha256_hash: VALID_SHA,
                      status_upload: "disponivel",
                      enviado_por: "col-access",
                      criado_em: "2026-12-11T10:00:00Z",
                      atualizado_em: "2026-12-11T10:00:00Z",
                    },
                    error: null,
                  }),
                })),
              })),
            })),
          };
        }
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: CLIENTE_ID, cliente_id: CLIENTE_ID },
                error: null,
              }),
            })),
          })),
        };
      }),
    } as unknown as SupabaseClient;

    const access = await issueDocumentAccessUrl(
      client,
      "doc-ok",
      { finalidade: "visualizacao" },
      TEST_META
    );

    expect(access.expiresInSeconds).toBe(60);
    expect(access.signedUrl).toBe("https://exemplo.supabase.co/signed-view");
    expect(rpcSpy).toHaveBeenCalledWith(
      "registrar_auditoria",
      expect.objectContaining({
        p_acao: "visualizar_documento",
        p_entidade_id: "doc-ok",
        p_sucesso: true,
      })
    );
  });

  it("quarentena upload e nao gera 500 se o Storage falhar na rede durante /confirm", async () => {
    const removeSpy = vi.fn().mockRejectedValue(new Error("remove timeout"));
    const rpcSpy = vi.fn().mockResolvedValue({ data: null, error: null });

    globalThis.fetch = vi
      .fn()
      .mockRejectedValue(new Error("network timeout")) as unknown as typeof fetch;

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "auth-col-doc-1" } },
          error: null,
        }),
      },
      rpc: rpcSpy,
      storage: {
        from: vi.fn(() => ({
          createSignedUrl: vi.fn().mockResolvedValue({
            data: { signedUrl: "https://exemplo.supabase.co/signed-read" },
            error: null,
          }),
          remove: removeSpy,
        })),
      },
      from: vi.fn((table: string) => {
        if (table === "colaboradores") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: createActor("col-doc-1", "advogado"),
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
                    id: "doc-net-err",
                    cliente_id: CLIENTE_ID,
                    caso_id: CASO_ID,
                    atualizacao_id: null,
                    provedor: "supabase",
                    bucket_nome: "documentos-privados",
                    chave_arquivo: `clientes/${CLIENTE_ID}/55555555-5555-4555-8555-555555555555.pdf`,
                    nome_original: "cnis.pdf",
                    categoria_documento: "cnis",
                    mime_type: "application/pdf",
                    tamanho_bytes: 500,
                    sha256_hash: VALID_SHA,
                    status_upload: "pendente",
                    enviado_por: "col-doc-1",
                    criado_em: "2026-12-11T10:00:00Z",
                    atualizado_em: "2026-12-11T10:00:00Z",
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
      confirmDocumentUpload(client, "doc-net-err", TEST_META)
    ).rejects.toMatchObject({
      status: 422,
      code: "INVALID_UPLOAD_BINARY",
    });

    expect(rpcSpy).toHaveBeenCalledWith("quarentenar_upload_documento", {
      p_documento_id: "doc-net-err",
      p_motivo: "erro_rede_ao_inspecionar_objeto|storage_cleanup_falhou",
    });
  });

  it("audita tentativa de acesso a documento ainda pendente ou indisponivel (409)", async () => {
    const rpcSpy = vi.fn().mockResolvedValue({ data: "log-1", error: null });

    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "auth-col-access-2" } },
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
                  data: createActor("col-access-2", "advogado"),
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
                    id: "doc-pend",
                    cliente_id: CLIENTE_ID,
                    caso_id: CASO_ID,
                    atualizacao_id: null,
                    provedor: "supabase",
                    bucket_nome: "documentos-privados",
                    chave_arquivo: `clientes/${CLIENTE_ID}/66666666-6666-4666-8666-666666666666.pdf`,
                    nome_original: "pend.pdf",
                    categoria_documento: "cnis",
                    mime_type: "application/pdf",
                    tamanho_bytes: 500,
                    sha256_hash: VALID_SHA,
                    status_upload: "pendente",
                    enviado_por: "col-access-2",
                    criado_em: "2026-12-11T10:00:00Z",
                    atualizado_em: "2026-12-11T10:00:00Z",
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
      issueDocumentAccessUrl(
        client,
        "doc-pend",
        { finalidade: "visualizacao" },
        TEST_META
      )
    ).rejects.toMatchObject({
      status: 409,
      code: "DOCUMENTO_UNAVAILABLE",
    });

    expect(rpcSpy).toHaveBeenCalledWith(
      "registrar_auditoria",
      expect.objectContaining({
        p_acao: "acesso_negado_documento",
        p_entidade_id: "doc-pend",
        p_sucesso: false,
      })
    );
  });

  it("garante fronteiras estaticas: sem service_role nos modulos de negocio nem SDK Supabase em Client Components", () => {
    const srcRoot = join(process.cwd(), "src");
    const files = collectFiles(srcRoot);

    for (const file of files) {
      const content = readFileSync(file, "utf8");
      const rel = file.replace(srcRoot, "").replaceAll("\\", "/");

      if (
        rel.startsWith("/modules/") &&
        !rel.startsWith("/modules/colaboradores/")
      ) {
        expect(content).not.toContain("supabase/admin");
        expect(content).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
      }

      if (content.includes('"use client"') || content.includes("'use client'")) {
        expect(content).not.toContain("@supabase/");
        expect(content).not.toContain("@/infra/");
      }
    }
  });
});
