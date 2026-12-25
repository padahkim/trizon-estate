import { IngestError } from "./mlit.ts";

export interface IngestEnvironment {
  mlitApiKey: string;
  supabaseUrl: string;
  serviceRoleKey: string;
}

/** Inherited variables only. This module never reads files or imports web server-only. */
export function readIngestEnv(environment: Record<string, string | undefined>): IngestEnvironment {
  const mlitApiKey = environment.MLIT_API_KEY;
  const supabaseUrl = environment.SUPABASE_URL;
  const serviceRoleKey = environment.SUPABASE_SERVICE_ROLE_KEY;
  if (!mlitApiKey || !supabaseUrl || !serviceRoleKey || [mlitApiKey, supabaseUrl, serviceRoleKey].some((value) => /\s/.test(value))) {
    throw new IngestError("INGEST_ENV");
  }
  try {
    const url = new URL(supabaseUrl);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new Error();
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/") throw new Error();
  } catch { throw new IngestError("INGEST_ENV"); }
  return { mlitApiKey, supabaseUrl, serviceRoleKey };
}
