export function getSupabasePublicEnv() {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!rawUrl || !anonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY."
    );
  }

  let normalizedUrl: string;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") {
      throw new Error("Supabase URL must use HTTPS.");
    }
    normalizedUrl = parsed.origin;
  } catch (err) {
    throw new Error(
      `Invalid NEXT_PUBLIC_SUPABASE_URL: ${
        err instanceof Error ? err.message : "malformed URL"
      }`
    );
  }

  return { url: normalizedUrl, anonKey };
}

export function getSupabaseServiceRoleKey(): string {
  if (typeof window !== "undefined") {
    throw new Error(
      "SECURITY VIOLATION: SUPABASE_SERVICE_ROLE_KEY must never be accessed in the browser."
    );
  }
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY.");
  }
  return key;
}
