import { type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import {
  decryptClientSecret,
  encryptClientSecret,
  VaultConfigError,
} from "@/infra/vault";
import { formatCpfInput } from "@/shared/previdenciario";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { checkRateLimit } from "@/shared/rate-limit";
import {
  AppServiceError,
  mapAppErrorResponse,
  requireActiveColaborador,
} from "@/shared/service-error";

const uuidSchema = z.string().uuid();

const saveSenhaGovSchema = z.object({
  senha_gov: z
    .string()
    .trim()
    .min(4, "Senha Gov.br deve ter ao menos 4 caracteres.")
    .max(128, "Senha Gov.br excede 128 caracteres."),
});

interface SensivelRpcRow {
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

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const meta = extractRequestMeta(request);
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return jsonNoStore({ error: "Identificador de cliente invalido." }, 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const actor = await requireActiveColaborador(supabase, meta);

    const rate = checkRateLimit(`sensivel:${actor.id}`, 30, 60_000);
    if (!rate.allowed) {
      return jsonNoStore(
        {
          error: "Limite de consultas de dados sensiveis atingido. Aguarde.",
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
          error:
            "Ative ou verifique o MFA (aal2) para visualizar CPF completo e senha Gov.br.",
          code: "MFA_REQUIRED",
        },
        403
      );
    }

    const { data, error } = await supabase.rpc(
      "obter_dados_sensiveis_cliente_aal2",
      { p_cliente_id: id }
    );

    if (error) {
      const status =
        error.code === "P0002" ? 404 : error.code === "42501" ? 403 : 400;
      throw new AppServiceError(
        status,
        error.code === "42501" ? "MFA_REQUIRED" : "SENSIVEL_READ_FAILED",
        status === 404
          ? "Cliente nao encontrado."
          : "Verificacao MFA (aal2) obrigatoria para acessar estes dados.",
        meta.requestId
      );
    }

    const row = (Array.isArray(data) ? data[0] : data) as SensivelRpcRow | null;
    if (!row) {
      return jsonNoStore({ error: "Cliente nao encontrado." }, 404);
    }

    let senhaGov: string | null = null;
    let vaultUnavailable = false;
    if (
      row.pode_ver_senha_gov &&
      row.senha_gov_ciphertext &&
      row.senha_gov_iv &&
      row.senha_gov_auth_tag &&
      row.key_version
    ) {
      try {
        senhaGov = decryptClientSecret(id, {
          ciphertext: row.senha_gov_ciphertext,
          iv: row.senha_gov_iv,
          authTag: row.senha_gov_auth_tag,
          keyVersion: row.key_version,
        });
      } catch (err) {
        if (err instanceof VaultConfigError) {
          vaultUnavailable = true;
        } else {
          throw new AppServiceError(
            500,
            "VAULT_DECRYPT_FAILED",
            "Falha ao descriptografar credencial Gov.br.",
            meta.requestId
          );
        }
      }
    }

    return jsonNoStore(
      {
        cpf: formatCpfInput(row.cpf),
        representante_cpf: row.representante_cpf
          ? formatCpfInput(row.representante_cpf)
          : null,
        possui_senha_gov: row.possui_senha_gov,
        pode_ver_senha_gov: row.pode_ver_senha_gov,
        senha_gov: senhaGov,
        vault_unavailable: vaultUnavailable,
      },
      200
    );
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOrigin(request)) {
    return jsonNoStore({ error: "Origem nao autorizada." }, 403);
  }

  const meta = extractRequestMeta(request);
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return jsonNoStore({ error: "Identificador de cliente invalido." }, 400);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Corpo da requisicao invalido." }, 400);
  }

  const parsed = saveSenhaGovSchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore(
      {
        error:
          parsed.error.issues[0]?.message ?? "Senha Gov.br invalida.",
      },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const actor = await requireActiveColaborador(supabase, meta);

    if (
      actor.papel !== "admin" &&
      actor.papel !== "advogado" &&
      actor.papel !== "analista"
    ) {
      return jsonNoStore(
        { error: "Seu papel nao permite cadastrar ou alterar senha Gov.br." },
        403
      );
    }

    const { data: aalData } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalData?.currentLevel !== "aal2") {
      return jsonNoStore(
        {
          error:
            "Ative ou verifique o MFA (aal2) para cadastrar ou alterar a senha Gov.br.",
          code: "MFA_REQUIRED",
        },
        403
      );
    }

    let encrypted: ReturnType<typeof encryptClientSecret>;
    try {
      encrypted = encryptClientSecret(id, parsed.data.senha_gov);
    } catch (err) {
      if (err instanceof VaultConfigError) {
        return jsonNoStore(
          {
            error:
              "Cofre Gov.br nao configurado no servidor (defina CLIENT_VAULT_KEY de 64 hex no ambiente).",
            code: "VAULT_NOT_CONFIGURED",
          },
          503
        );
      }
      throw err;
    }

    const { error } = await supabase.rpc("salvar_senha_gov_cliente_aal2", {
      p_cliente_id: id,
      p_ciphertext: encrypted.ciphertext,
      p_iv: encrypted.iv,
      p_auth_tag: encrypted.authTag,
      p_key_version: encrypted.keyVersion,
    });

    if (error) {
      const status =
        error.code === "P0002" ? 404 : error.code === "42501" ? 403 : 400;
      throw new AppServiceError(
        status,
        "VAULT_SAVE_FAILED",
        status === 404
          ? "Cliente nao encontrado."
          : "Nao foi possivel salvar a senha Gov.br.",
        meta.requestId
      );
    }

    return jsonNoStore({ ok: true }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
