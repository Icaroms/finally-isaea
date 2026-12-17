import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { BENEFICIO_CHECKLIST_KEYS } from "@/modules/ia/beneficios-checklist";
import { gerarPacoteZipCliente } from "@/modules/ia/service";
import { extractRequestMeta, isSameOrigin, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

export const maxDuration = 60;

const uuidSchema = z.string().uuid();
const bodySchema = z.object({
  beneficio: z.enum(BENEFICIO_CHECKLIST_KEYS),
});

export async function POST(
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

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return jsonNoStore({ error: "Beneficio selecionado invalido." }, 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const pacote = await gerarPacoteZipCliente(
      supabase,
      id,
      parsed.data.beneficio,
      meta
    );

    const safeBytes = new Uint8Array(pacote.bytes);
    return new NextResponse(safeBytes, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${pacote.filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
