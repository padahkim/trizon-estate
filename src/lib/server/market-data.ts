import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { MarketResult } from "../../types/market";
import { parseMarketData } from "../domain/market-schema";
import { readMarketEnv } from "./env";

/** One uncached public snapshot per call. Never return SDK objects or error text. */
export async function loadMarketData(): Promise<MarketResult> {
  try {
    if (process.env.NODE_ENV === "development" && process.env.TRIZON_DEMO === "1") {
      const { createSyntheticMarketData } = await import("../dev/market-fixture");
      return { marketData: createSyntheticMarketData(), error: null, isDemo: true };
    }
    const environment = readMarketEnv();
    if (!environment) return { marketData: null, error: "unavailable" };

    const signal = AbortSignal.timeout(5000);
    const client = createClient(environment.supabaseUrl, environment.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: async (input, init) => {
          const response = await fetch(input, { ...init, signal, cache: "no-store", redirect: "error" });
          if (response.status !== 200) return response;
          // The RPC returns JSON null for an empty DB. Do not accept an empty HTTP
          // body, which the SDK otherwise normalizes to the same null value.
          const body = await response.text();
          if (!body.trim()) throw new Error("Invalid RPC response");
          return new Response(body, { status: response.status, headers: response.headers });
        },
      },
    });
    const { data, error, status } = await client.rpc("get_market_data").abortSignal(signal).retry(false);
    if (error || status !== 200) return { marketData: null, error: "unavailable" };
    if (data === null) return { marketData: null, error: null };
    return { marketData: parseMarketData(data), error: null };
  } catch {
    return { marketData: null, error: "unavailable" };
  }
}
