import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { listAtendentesAtivos } from "@/modules/cargos/service";
import { extractRequestMeta, jsonNoStore } from "@/shared/http";
import { mapAppErrorResponse } from "@/shared/service-error";

export async function GET(request: NextRequest) {
  const meta = extractRequestMeta(request);
  try {
    const supabase = await createSupabaseServerClient();
    const atendentes = await listAtendentesAtivos(supabase, meta);
    return jsonNoStore({ atendentes }, 200);
  } catch (error) {
    return mapAppErrorResponse(error, meta.requestId);
  }
}
