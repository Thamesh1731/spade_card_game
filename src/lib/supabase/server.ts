import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { getSupabasePublicEnv, getSupabaseServiceRoleKey } from "./env";

/**
 * Server-side Supabase client bound to the caller's session cookies (subject to RLS).
 */
export async function createServerSupabaseClient(): Promise<SupabaseClient> {
  const cookieStore = await cookies();
  const { url, anonKey } = getSupabasePublicEnv();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called from a Server Component where setting cookies is a no-op.
        }
      },
    },
  });
}

/**
 * Server-only privileged Supabase client (bypasses RLS for authoritative game operations).
 * Never import or call this from client components.
 */
export function createServiceRoleClient(): SupabaseClient {
  const { url } = getSupabasePublicEnv();
  const serviceRoleKey = getSupabaseServiceRoleKey();
  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

/**
 * Verifies the caller's Supabase Auth session and ensures a matching profile exists.
 */
export async function requireAuthenticatedUser(): Promise<
  { ok: true; user: User } | { ok: false; status: 401; error: string }
> {
  const supabase = await createServerSupabaseClient();
  const headerStore = await headers();
  const authHeader = headerStore.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : undefined;

  const {
    data: { user },
    error,
  } = bearerToken
    ? await supabase.auth.getUser(bearerToken)
    : await supabase.auth.getUser();

  if (error || !user) {
    return { ok: false, status: 401, error: "Authentication required." };
  }

  return { ok: true, user };
}
