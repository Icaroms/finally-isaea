import { type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/infra/supabase/server";
import { mapColaboradorErrorResponse } from "@/modules/colaboradores/http-error";
import { listColaboradores } from "@/modules/colaboradores/service";
import { extractRequestMeta, jsonNoStore } from "@/shared/http";

export async function GET(request: NextRequest) {
  const meta = extractRequestMeta(request);
  try {
    const supabase = await createSupabaseServerClient();
    const colaboradores = await listColaboradores(supabase, meta);
    return jsonNoStore({ colaboradores }, 200);
  } catch (error) {
    return mapColaboradorErrorResponse(error, meta.requestId);
  }
}
