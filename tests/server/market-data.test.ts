import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createSyntheticMarketData } from "../../src/lib/dev/market-fixture";
import { startRpcServer, SYNTHETIC_ANON_KEY } from "../fixtures/rpc-server";
import { loadMarketData } from "../../src/lib/server/market-data";

vi.mock("server-only", () => ({}));

const unavailable = { marketData: null, error: "unavailable" };
let fixture: Awaited<ReturnType<typeof startRpcServer>> | undefined;

beforeEach(() => {
  // Explicit synthetic environment only; never read inherited credentials.
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("TRIZON_DEMO", "");
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_ANON_KEY", "");
});

afterEach(async () => {
  await fixture?.close();
  fixture = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function connect(response?: Parameters<typeof startRpcServer>[0]) {
  fixture = await startRpcServer(response);
  vi.stubEnv("SUPABASE_URL", fixture.url);
  vi.stubEnv("SUPABASE_ANON_KEY", SYNTHETIC_ANON_KEY);
  return fixture;
}

describe("loadMarketData through actual supabase-js HTTP", () => {
  test("calls only get_market_data once with anon headers, no cache and a 5000ms signal", async () => {
    const server = await connect();
    vi.stubEnv("MLIT_API_KEY", "synthetic-operator-mlit");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-operator-service");
    const actualFetch = globalThis.fetch;
    const calls = vi.spyOn(globalThis, "fetch").mockImplementation(actualFetch);
    const signal = AbortSignal.timeout(5000);
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(signal);
    const result = await loadMarketData();
    expect(result).toEqual({ marketData: createSyntheticMarketData(), error: null });
    expect(timeout).toHaveBeenCalledExactlyOnceWith(5000);
    expect(calls).toHaveBeenCalledTimes(1);
    expect(calls.mock.calls[0][1]).toMatchObject({ signal, cache: "no-store", redirect: "error" });
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]).toMatchObject({ method: "POST", url: "/rest/v1/rpc/get_market_data", body: "{}" });
    const request = JSON.stringify(server.requests);
    expect(request).not.toContain("synthetic-operator");
    expect(JSON.stringify(result)).not.toContain(SYNTHETIC_ANON_KEY);
  });

  test("returns only validated public fields, dropping raw rows and database objects", async () => {
    const data = createSyntheticMarketData();
    const dirty = { ...data, rawRows: "synthetic-private-rows", db: "synthetic-db-client", key: SYNTHETIC_ANON_KEY };
    Object.assign(dirty.wards[0], { privateRow: "synthetic-private-rows" });
    Object.assign(dirty.wards[0].points[0], { accessToken: SYNTHETIC_ANON_KEY });
    await connect({ body: dirty });
    expect(await loadMarketData()).toEqual({ marketData: createSyntheticMarketData(), error: null });
  });

  test("distinguishes a valid null snapshot from failure, without caching empty responses", async () => {
    const server = await connect({ body: null });
    expect(await loadMarketData()).toEqual({ marketData: null, error: null });
    server.setResponse({ body: createSyntheticMarketData() });
    expect((await loadMarketData()).marketData).toEqual(createSyntheticMarketData());
    expect(server.requests).toHaveLength(2);
  });

  test.each([401, 403, 404, 429, 500, 503])("HTTP %s is unavailable with one attempt and no leaked error", async (status) => {
    const server = await connect({ status, body: { message: `synthetic-private-error ${SYNTHETIC_ANON_KEY}`, details: "synthetic-private-url" } });
    const logs = [vi.spyOn(console, "error"), vi.spyOn(console, "warn"), vi.spyOn(console, "log")];
    expect(await loadMarketData()).toEqual(unavailable);
    expect(server.requests).toHaveLength(1);
    logs.forEach((log) => expect(log).not.toHaveBeenCalled());
  });

  test.each([
    { body: [] }, { body: {} }, { body: "synthetic-private-error" }, { rawBody: "not JSON" }, { rawBody: "" },
    { status: 204 }, { status: 404, rawBody: "" },
    { body: { ...createSyntheticMarketData(), wards: [] } },
  ])("malformed/unexpected response is unavailable: %#", async (response) => {
    await connect(response);
    expect(await loadMarketData()).toEqual(unavailable);
  });

  test("does not follow redirects or forward credentials to another endpoint", async () => {
    const server = await connect({ status: 307, headers: { Location: "/unexpected-target" } });
    expect(await loadMarketData()).toEqual(unavailable);
    expect(server.requests).toHaveLength(1);
  });

  test("network failure is safe and is not retried or cached", async () => {
    await connect();
    const actualFetch = globalThis.fetch;
    const calls = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error(`synthetic-private-url ${SYNTHETIC_ANON_KEY}`));
    expect(await loadMarketData()).toEqual(unavailable);
    expect(calls).toHaveBeenCalledTimes(1);
    calls.mockImplementation(actualFetch);
    expect((await loadMarketData()).marketData).toEqual(createSyntheticMarketData());
    expect(calls).toHaveBeenCalledTimes(2);
  });

  test("actually aborts a hanging HTTP request at five seconds", async () => {
    const server = await connect({ delayMs: 15_000 });
    let signal: AbortSignal | null | undefined;
    const actualFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      signal = init?.signal;
      return actualFetch(input, init);
    });
    const started = performance.now();
    expect(await loadMarketData()).toEqual(unavailable);
    expect(performance.now() - started).toBeGreaterThanOrEqual(4800);
    expect(performance.now() - started).toBeLessThan(7000);
    expect(signal?.aborted).toBe(true);
    expect(server.requests).toHaveLength(1);
  }, 8000);
});

describe("development demo boundary", () => {
  test("missing configuration is unavailable and never falls back to synthetic data", async () => {
    const calls = vi.spyOn(globalThis, "fetch");
    expect(await loadMarketData()).toEqual(unavailable);
    expect(calls).not.toHaveBeenCalled();
  });

  test("only explicit development demo returns a marked synthetic snapshot without HTTP", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TRIZON_DEMO", "1");
    const calls = vi.spyOn(globalThis, "fetch");
    expect(await loadMarketData()).toEqual({ marketData: createSyntheticMarketData(), error: null, isDemo: true });
    expect(calls).not.toHaveBeenCalled();
  });

  test.each(["production", "test"])("demo flag cannot expose fixture in %s", async (mode) => {
    vi.stubEnv("NODE_ENV", mode);
    vi.stubEnv("TRIZON_DEMO", "1");
    expect(await loadMarketData()).toEqual(unavailable);
    const server = await connect({ body: null });
    expect(await loadMarketData()).toEqual({ marketData: null, error: null });
    expect(server.requests).toHaveLength(1);
  });

  test.each(["", "true", "0"])("ordinary development with flag '%s' has no synthetic fallback", async (flag) => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TRIZON_DEMO", flag);
    expect(await loadMarketData()).toEqual(unavailable);
    await connect({ body: null });
    expect(await loadMarketData()).toEqual({ marketData: null, error: null });
  });
});
