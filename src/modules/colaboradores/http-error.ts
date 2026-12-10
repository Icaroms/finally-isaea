import { ColaboradorServiceError } from "@/modules/colaboradores/service";
import { jsonNoStore } from "@/shared/http";

export function mapColaboradorErrorResponse(
  error: unknown,
  requestId: string
) {
  if (error instanceof ColaboradorServiceError) {
    return jsonNoStore(
      {
        error: error.message,
        code: error.code,
        request_id: error.requestId,
      },
      error.status
    );
  }

  return jsonNoStore(
    {
      error: "Erro interno ao processar solicitacao.",
      code: "INTERNAL_ERROR",
      request_id: requestId,
    },
    500
  );
}
