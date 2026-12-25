import { createServer } from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import { createSyntheticMarketData } from "../../src/lib/dev/market-fixture.ts";

export const SYNTHETIC_ANON_KEY = "synthetic-test-anon-key-not-a-real-credential";

export interface RpcRequest { method: string | undefined; url: string | undefined; headers: IncomingHttpHeaders; body: string }
export interface RpcResponse { status?: number; body?: unknown; rawBody?: string; delayMs?: number; headers?: Record<string, string> }

/** Loopback-only fixture. No environment/files, external traffic or real credentials. */
export async function startRpcServer(initialResponse: RpcResponse = { body: createSyntheticMarketData() }) {
  const requests: RpcRequest[] = [];
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let response = initialResponse;
  const server = createServer(async (request, result) => {
    let body = "";
    for await (const chunk of request) body += chunk.toString();
    requests.push({ method: request.method, url: request.url, headers: request.headers, body });
    if (request.method !== "POST" || request.url !== "/rest/v1/rpc/get_market_data"
      || request.headers.apikey !== SYNTHETIC_ANON_KEY
      || request.headers.authorization !== `Bearer ${SYNTHETIC_ANON_KEY}` || body !== "{}") {
      result.writeHead(403, { "Content-Type": "application/json" });
      result.end(JSON.stringify({ message: "Synthetic fixture request rejected" }));
      return;
    }
    const current = response;
    const send = () => {
      result.writeHead(current.status ?? 200, { "Content-Type": "application/json", ...current.headers });
      result.end(current.rawBody ?? JSON.stringify(current.body ?? null));
    };
    if (current.delayMs) {
      const timer = setTimeout(() => { timers.delete(timer); send(); }, current.delayMs);
      timers.add(timer);
      result.once("close", () => { clearTimeout(timer); timers.delete(timer); });
    } else send();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Synthetic RPC fixture did not bind");
  return {
    url: `http://127.0.0.1:${address.port}`, requests,
    setResponse(next: RpcResponse) { response = next; },
    async close() {
      for (const timer of timers) clearTimeout(timer);
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        server.closeAllConnections();
      });
    },
  };
}
