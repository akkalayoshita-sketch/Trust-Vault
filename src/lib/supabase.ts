import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { getSupabaseConfig } from "@/lib/config";

export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey) {
    throw new Error("Supabase URL and anon key are not configured.");
  }

  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot mutate cookies during render; Proxy handles refresh.
        }
      },
    },
  });
}

const globalForAdmin = globalThis as unknown as {
  __trustvaultSupabaseAdmin?: SupabaseClient;
};

export function getSupabaseAdminClient(): SupabaseClient {
  if (globalForAdmin.__trustvaultSupabaseAdmin) {
    return globalForAdmin.__trustvaultSupabaseAdmin;
  }
  const { url, serviceRoleKey } = getSupabaseConfig();
  if (!url || !serviceRoleKey) {
    throw new Error("Supabase URL and service_role key are not configured.");
  }
  globalForAdmin.__trustvaultSupabaseAdmin = createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  return globalForAdmin.__trustvaultSupabaseAdmin;
}
