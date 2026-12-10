import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  ColaboradorServiceError,
  inviteColaborador,
  listColaboradores,
  offboardColaborador,
  updateColaboradorPapel,
} from "@/modules/colaboradores/service";

const TEST_META = {
  requestId: "11111111-1111-4111-8111-111111111111",
  userAgent: "vitest",
  enderecoIp: "127.0.0.1",
};

interface RowShape {
  id: string;
  auth_user_id: string;
  nome_completo: string;
  email: string;
  papel: "admin" | "advogado" | "analista" | "atendimento" | "estagiario";
  status: "ativo" | "inativo";
  criado_em: string;
  atualizado_em: string;
  criado_por: string | null;
  desativado_em: string | null;
  desativado_por: string | null;
}

interface MockClientOptions {
  userId: string | null;
  aal: "aal1" | "aal2";
  actorRow?: RowShape | null;
  targetRow?: RowShape | null;
  existingByEmail?: RowShape | null;
  insertedRow?: RowShape | null;
  insertError?: string | null;
}

function createAdminRow(): RowShape {
  return {
    id: "col-admin",
    auth_user_id: "auth-admin",
    nome_completo: "Admin Teste",
    email: "admin@escritorio.local",
    papel: "admin",
    status: "ativo",
    criado_em: "2026-12-10T10:00:00Z",
    atualizado_em: "2026-12-10T10:00:00Z",
    criado_por: null,
    desativado_em: null,
    desativado_por: null,
  };
}

function createTargetRow(overrides: Partial<RowShape> = {}): RowShape {
  return {
    id: "col-alvo",
    auth_user_id: "auth-alvo",
    nome_completo: "Analista Alvo",
    email: "analista@escritorio.local",
    papel: "analista",
    status: "ativo",
    criado_em: "2026-12-10T10:00:00Z",
    atualizado_em: "2026-12-10T10:00:00Z",
    criado_por: "col-admin",
    desativado_em: null,
    desativado_por: null,
    ...overrides,
  };
}

function createMockSupabase(options: MockClientOptions) {
  const rpcSpy = vi.fn().mockResolvedValue({ data: "log-id", error: null });

  const client = {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: options.userId ? { id: options.userId } : null },
        error: null,
      }),
      mfa: {
        getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({
          data: { currentLevel: options.aal, nextLevel: "aal2" },
          error: null,
        }),
      },
    },
    rpc: rpcSpy,
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn((col: string) => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data:
              col === "auth_user_id"
                ? (options.actorRow ?? null)
                : col === "email"
                  ? (options.existingByEmail ?? null)
                  : (options.targetRow ?? null),
            error: null,
          }),
        })),
        order: vi.fn().mockResolvedValue({
          data: options.actorRow ? [options.actorRow] : [],
          error: null,
        }),
      })),
      insert: vi.fn(() => ({
        select: vi.fn(() => ({
          single: vi.fn().mockResolvedValue({
            data: options.insertedRow ?? null,
            error: options.insertError ? { message: options.insertError } : null,
          }),
        })),
      })),
      update: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            select: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: options.targetRow
                  ? {
                      ...options.targetRow,
                      status: "inativo",
                      desativado_em: "2026-12-10T12:00:00Z",
                      desativado_por: options.actorRow?.id ?? null,
                    }
                  : null,
                error: null,
              }),
            })),
          })),
        })),
      })),
    })),
  };

  return { client: client as unknown as SupabaseClient, rpcSpy };
}

function withEnv<T>(
  vars: Record<string, string | undefined>,
  fn: () => Promise<T>
): Promise<T> {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  return fn().finally(() => {
    for (const [key, value] of previous.entries()) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

function collectPageFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectPageFiles(full));
    } else if (entry.name.endsWith(".tsx")) {
      files.push(full);
    }
  }
  return files;
}

describe("colaboradores service", () => {
  it("retorna 401 quando usuario nao esta autenticado", async () => {
    const { client } = createMockSupabase({ userId: null, aal: "aal1" });

    await expect(listColaboradores(client, TEST_META)).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHENTICATED",
    });
  });

  it("bloqueia admin sem MFA (aal1) e registra auditoria de falha", async () => {
    const { client, rpcSpy } = createMockSupabase({
      userId: "auth-admin",
      aal: "aal1",
    });

    await expect(listColaboradores(client, TEST_META)).rejects.toMatchObject({
      status: 403,
      code: "MFA_REQUIRED",
    });

    expect(rpcSpy).toHaveBeenCalledWith(
      "registrar_auditoria",
      expect.objectContaining({
        p_acao: "acesso_negado_mfa",
        p_sucesso: false,
      })
    );
  });

  it("bloqueia papel nao-admin (estagiario) mesmo com aal2 e registra auditoria", async () => {
    const { client, rpcSpy } = createMockSupabase({
      userId: "auth-estag",
      aal: "aal2",
      actorRow: createTargetRow({
        id: "col-estag",
        auth_user_id: "auth-estag",
        papel: "estagiario",
      }),
    });

    await expect(listColaboradores(client, TEST_META)).rejects.toBeInstanceOf(
      ColaboradorServiceError
    );

    expect(rpcSpy).toHaveBeenCalledWith(
      "registrar_auditoria",
      expect.objectContaining({
        p_acao: "acesso_negado_admin",
        p_sucesso: false,
      })
    );
  });

  it("omite auth_user_id no DTO retornado por listColaboradores", async () => {
    const { client } = createMockSupabase({
      userId: "auth-admin",
      aal: "aal2",
      actorRow: createAdminRow(),
    });

    const list = await listColaboradores(client, TEST_META);
    expect(list).toHaveLength(1);
    expect("auth_user_id" in list[0]).toBe(false);
  });

  it("rejeita convite duplicado e faz rollback quando insercao no banco falha", async () => {
    const { client: dupClient } = createMockSupabase({
      userId: "auth-admin",
      aal: "aal2",
      actorRow: createAdminRow(),
      existingByEmail: createTargetRow(),
    });

    await withEnv(
      {
        SUPABASE_SERVICE_ROLE_KEY: "mock-key",
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
        NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      },
      async () => {
        await expect(
          inviteColaborador(
            dupClient,
            {
              nome_completo: "Novo Teste",
              email: "analista@escritorio.local",
              papel: "analista",
            },
            TEST_META
          )
        ).rejects.toMatchObject({
          status: 409,
          code: "EMAIL_ALREADY_EXISTS",
        });

        const deleteUser = vi.fn().mockResolvedValue(undefined);
        const { client: failClient } = createMockSupabase({
          userId: "auth-admin",
          aal: "aal2",
          actorRow: createAdminRow(),
          existingByEmail: null,
          insertError: "duplicate key",
        });

        await expect(
          inviteColaborador(
            failClient,
            {
              nome_completo: "Novo Teste",
              email: "novo@escritorio.local",
              papel: "advogado",
            },
            TEST_META,
            () => ({
              inviteUserByEmail: vi.fn().mockResolvedValue({
                authUserId: "auth-novo",
                error: null,
              }),
              deleteUser,
              banAndRevokeUser: vi.fn(),
            })
          )
        ).rejects.toMatchObject({
          status: 409,
          code: "COLLABORATOR_INSERT_FAILED",
        });

        expect(deleteUser).toHaveBeenCalledWith("auth-novo");
      }
    );
  });

  it("bloqueia alteracao de papel em colaborador inativo, no-op e auto-rebaixamento", async () => {
    const admin = createAdminRow();

    const { client: inactiveClient } = createMockSupabase({
      userId: "auth-admin",
      aal: "aal2",
      actorRow: admin,
      targetRow: createTargetRow({ status: "inativo" }),
    });
    await expect(
      updateColaboradorPapel(
        inactiveClient,
        "col-alvo",
        { papel: "advogado" },
        TEST_META
      )
    ).rejects.toMatchObject({ status: 409, code: "COLLABORATOR_INACTIVE" });

    const { client: noopClient } = createMockSupabase({
      userId: "auth-admin",
      aal: "aal2",
      actorRow: admin,
      targetRow: createTargetRow({ papel: "analista" }),
    });
    await expect(
      updateColaboradorPapel(
        noopClient,
        "col-alvo",
        { papel: "analista" },
        TEST_META
      )
    ).rejects.toMatchObject({ status: 409, code: "NO_CHANGE" });

    const { client: selfClient } = createMockSupabase({
      userId: "auth-admin",
      aal: "aal2",
      actorRow: admin,
      targetRow: admin,
    });
    await expect(
      updateColaboradorPapel(
        selfClient,
        admin.id,
        { papel: "advogado" },
        TEST_META
      )
    ).rejects.toMatchObject({ status: 409, code: "SELF_DEMOTE_FORBIDDEN" });
  });

  it("bloqueia auto-offboarding e executa ban/revogacao para admin aal2", async () => {
    const admin = createAdminRow();
    const target = createTargetRow();

    await withEnv({ SUPABASE_SERVICE_ROLE_KEY: "mock-key" }, async () => {
      const { client: selfClient } = createMockSupabase({
        userId: "auth-admin",
        aal: "aal2",
        actorRow: admin,
        targetRow: admin,
      });

      await expect(
        offboardColaborador(
          selfClient,
          admin.id,
          { motivo: "Auto desligamento" },
          TEST_META
        )
      ).rejects.toMatchObject({
        status: 409,
        code: "SELF_OFFBOARD_FORBIDDEN",
      });

      const { client, rpcSpy } = createMockSupabase({
        userId: "auth-admin",
        aal: "aal2",
        actorRow: admin,
        targetRow: target,
      });

      const banAndRevokeUser = vi.fn().mockResolvedValue(true);

      const result = await offboardColaborador(
        client,
        target.id,
        { motivo: "Desligamento programado" },
        TEST_META,
        () => ({
          inviteUserByEmail: vi.fn(),
          deleteUser: vi.fn(),
          banAndRevokeUser,
        })
      );

      expect(result.colaborador.status).toBe("inativo");
      expect("auth_user_id" in result.colaborador).toBe(false);
      expect(result.sessoesRevogadas).toBe(true);
      expect(banAndRevokeUser).toHaveBeenCalledWith("auth-alvo");
      expect(rpcSpy).toHaveBeenCalledWith(
        "registrar_auditoria",
        expect.objectContaining({
          p_acao: "offboard_colaborador",
          p_entidade_id: "col-alvo",
          p_sucesso: true,
        })
      );
    });
  });

  it("garante que paginas UI nao importam SDK Supabase nem client admin", () => {
    const appDir = join(process.cwd(), "src", "app");
    const pageFiles = collectPageFiles(appDir);

    expect(pageFiles.length).toBeGreaterThan(0);

    for (const file of pageFiles) {
      const content = readFileSync(file, "utf8");
      expect(content).not.toContain("@supabase/supabase-js");
      expect(content).not.toContain("@/infra/supabase/admin");
    }
  });
});
