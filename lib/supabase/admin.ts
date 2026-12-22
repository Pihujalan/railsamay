import "server-only";
import { createClient } from "@supabase/supabase-js";

// Elevated client. Server only, used for feed imports, alert fan-out and admin data loads,
// always after the caller's own permission has been checked.
export function adminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
