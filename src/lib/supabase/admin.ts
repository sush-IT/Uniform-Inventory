import { createClient as createSupabaseAdminClient } from "@supabase/supabase-js";
import { getSupabaseUrl, isServiceRoleConfigured } from "./env";

/**
 * Server-only Supabase admin client using SUPABASE_SERVICE_ROLE_KEY.
 * NEVER import this module into any Client Component.
 */
export function createAdminSupabaseClient() {
  if (!isServiceRoleConfigured()) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is missing in environment configuration."
    );
  }
  return createSupabaseAdminClient(
    getSupabaseUrl(),
    process.env.SUPABASE_SERVICE_ROLE_KEY as string,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }
  );
}
