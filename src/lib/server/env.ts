import "server-only";

export interface MarketEnvironment {
  supabaseUrl: string;
  anonKey: string;
}

/** Inherited web variables only. No environment files, operator keys or aliases. */
export function readMarketEnv(environment: Record<string, string | undefined> = process.env): MarketEnvironment | null {
  const supabaseUrl = environment.SUPABASE_URL;
  const anonKey = environment.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey || /\s/.test(supabaseUrl) || /\s/.test(anonKey) || anonKey.startsWith("sb_secret_")) return null;
  try {
    const url = new URL(supabaseUrl);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/") return null;
  } catch { return null; }
  return { supabaseUrl, anonKey };
}
