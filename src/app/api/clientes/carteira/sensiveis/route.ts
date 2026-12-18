import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { decryptClientSecret, VaultConfigError } from "@/infra/vault";
import { formatCpfInput } from "@/shared/previdenciario";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { checkRateLimit } from "@/shared/rate-limit";
import {
  mapAppErrorResponse,
  requireActiveColaborador,
} from "@/shared/service-error";

const loteSchema = z.object({
  cliente_ids: z.array(z.string().uuid()).max(200),
});

interface LoteRow {
  cliente_id: string;
  cpf: string;
  possui_senha_gov: boolean;
  pode_ver_senha_gov: boolean;
  senha_gov_ciphertext: string | null;
  senha_gov_iv: string | null;
  senha_gov_auth_tag: string | null;
  key_version: number | null;
  representante_cpf: string | null;
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return jsonNoStore({ error: "Origem nao autorizada." }, 403);
  }

  const meta = extractRequestMeta(request);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Corpo da requisicao invalido." }, 400);
  }

  const parsed = loteSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore({ error: "Lista de clientes invalida." }, 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const actor = await requireActiveColaborador(supabase, meta);

    const rate = checkRateLimit(`sensivel_lote:${actor.id}`, 30, 60_000);
    if (!rate.allowed) {
      return jsonNoStore(
        {
          error: "Limite de consultas atingido. Aguarde alguns segundos.",
          retry_after_seconds: rate.retryAfterSeconds,
        },
        429
      );
    }

    const { data: aalData } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalData?.currentLevel !== "aal2") {
      return jsonNoStore(
        {
          mfa_verified: false,
          code: "MFA_REQUIRED",
          items: {},
        },
        200
      );
    }

    if (parsed.data.cliente_ids.length === 0) {
      return jsonNoStore({ mfa_verified: true, items: {} }, 200);
    }

    const { data, error } = await supabase.rpc(
      "obter_dados_sensiveis_lote_aal2",
      { p_cliente_ids: parsed.data.cliente_ids }
    );

    if (error) {
      if (error.code === "42501") {
        return jsonNoStore(
          { mfa_verified: false, code: "MFA_REQUIRED", items: {} },
          200
        );
      }
      return jsonNoStore(
        { error: "Falha ao carregar dados sensiveis da lista." },
        500
      );
    }

    const rows = (data as LoteRow[] | null) ?? [];
    const items: Record<
      string,
      {
        cpf: string;
        representante_cpf: string | null;
        possui_senha_gov: boolean;
        pode_ver_senha_gov: boolean;
        senha_gov: string | null;
      }
    > = {};

    let vaultUnavailable = false;
    for (const row of rows) {
      let senhaGov: string | null = null;
      if (
        row.pode_ver_senha_gov &&
        row.senha_gov_ciphertext &&
        row.senha_gov_iv &&
        row.senha_gov_auth_tag &&
        row.key_version
      ) {
        try {
          senhaGov = decryptClientSecret(row.cliente_id, {
            ciphertext: row.senha_gov_ciphertext,
            iv: row.senha_gov_iv,
            authTag: row.senha_gov_auth_tag,
            keyVersion: row.key_version,
          });
        } catch (err) {
          if (err instanceof VaultConfigError) {
            vaultUnavailable = true;
          }
        }
      }

      items[row.cliente_id] = {
        cpf: formatCpfInput(row.cpf),
        representante_cpf: row.representante_cpf
          ? formatCpfInput(row.representante_cpf)
          : null,
        possui_senha_gov: row.possui_senha_gov,
        pode_ver_senha_gov: row.pode_ver_senha_gov,
        senha_gov: senhaGov,
      };
    }

    return jsonNoStore(
      {
        mfa_verified: true,
        vault_unavailable: vaultUnavailable,
        items,
      },
      200
    );
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
