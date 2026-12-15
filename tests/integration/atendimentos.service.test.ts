import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  finalizarAtendimentoComercial,
  puxarAtendimentoComercial,
  redirecionarAtendimentoAguardando,
} from "@/modules/atendimentos/service";
import { AppServiceError } from "@/shared/service-error";

const META = {
  requestId: "req-test-atend",
  enderecoIp: "127.0.0.1",
  userAgent: "vitest",
};

function createMockSupabase(rpcImpl: (fn: string, params?: unknown) => unknown) {
  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: "auth-u1" } },
        error: null,
      }),
    },
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({
            data: {
              id: "colab-1",
              nome_completo: "Consultor Teste",
              email: "consultor@example.com",
              papel: "analista",
              status: "ativo",
            },
            error: null,
          }),
        }),
      }),
    }),
    rpc: vi.fn(async (fn: string, params?: unknown) => rpcImpl(fn, params)),
  } as unknown as SupabaseClient;
}

describe("Atendimentos service (concorrencia e finalizacao)", () => {
  it("retorna HTTP 409 quando atendimento ja foi puxado concorrentemente", async () => {
    const supabase = createMockSupabase((fn) => {
      if (fn === "puxar_atendimento_comercial") {
        return {
          data: null,
          error: {
            code: "P0001",
            message: "atendimento ja foi puxado ou encerrado",
          },
        };
      }
      return { data: null, error: null };
    });

    await expect(
      puxarAtendimentoComercial(
        supabase,
        "00000000-0000-4000-8000-000000000001",
        META
      )
    ).rejects.toMatchObject({
      status: 409,
      code: "ATENDIMENTO_CONFLICT",
    } satisfies Partial<AppServiceError>);
  });

  it("finaliza e encaminha atendimento para outra mesa com sucesso", async () => {
    const supabase = createMockSupabase((fn) => {
      if (fn === "finalizar_atendimento_comercial") {
        return {
          data: [
            {
              id: "00000000-0000-4000-8000-000000000001",
              status: "atendido",
              finalizou_atendimento_em: "2026-12-11T18:00:00Z",
              encaminhado_id: "00000000-0000-4000-8000-000000000002",
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const result = await finalizarAtendimentoComercial(
      supabase,
      "00000000-0000-4000-8000-000000000001",
      {
        resumo_atendimento: "Encaminhar para analise juridica",
        encaminhar_mesa: "consultor_juridico",
      },
      META
    );

    expect(result.status).toBe("atendido");
    expect(result.encaminhado_id).toBe(
      "00000000-0000-4000-8000-000000000002"
    );
  });

  it("redireciona atendimento aguardando para outra mesa sem puxar", async () => {
    const supabase = createMockSupabase((fn) => {
      if (fn === "redirecionar_atendimento_aguardando") {
        return {
          data: [
            {
              id: "00000000-0000-4000-8000-000000000001",
              mesa_destino: "consultor_juridico",
              atendente_alvo_id: null,
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const result = await redirecionarAtendimentoAguardando(
      supabase,
      "00000000-0000-4000-8000-000000000001",
      { mesa_destino: "consultor_juridico", atendente_alvo_id: null },
      META
    );

    expect(result.mesa_destino).toBe("consultor_juridico");
  });
});
