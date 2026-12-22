import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// Supabase client that acts as the signed-in user (their token), so Row Level Security applies.
export async function userClient() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // called from a Server Component; middleware refreshes the session instead
        }
      },
    },
  });
}

export async function currentUser() {
  const sb = await userClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) return { sb, user: null, profile: null, dbError: null as string | null };
  const { data: profile, error } = await sb.from("profiles").select("id, email, display_name, role").eq("id", data.user.id).maybeSingle();
  // A signed-in user always has a profile row, so a failed or empty read means the database setup is incomplete.
  const dbError = error ? error.message : profile ? null : "Your profile could not be read.";
  return { sb, user: data.user, profile: profile as { id: string; email: string; display_name: string; role: "passenger" | "station_master" | "supervisor" | "admin" } | null, dbError };
}
