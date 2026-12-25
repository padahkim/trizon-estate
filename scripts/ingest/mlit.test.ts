import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { fetchQuarter } from "./mlit.ts";

const key = "SYNTHETIC_MLIT_KEY";
const row = {
  PriceCategory: "不動産取引価格情報", Type: "中古マンション等", MunicipalityCode: "13101",
  Period: "2026年第1四半期", Use: "住宅", Purpose: "事務所", TradePrice: "60000000", Area: "60",
};
const json = (data: unknown = [row]) => Response.json({ status: "OK", data });

test("requests only official XIT001 with explicit Japanese Tokyo transaction quarter and no redirects", async () => {
  let calls = 0;
  const rows = await fetchQuarter("2026-Q1", key, { fetchImpl: async (input, init) => {
    calls++;
    const url = new URL(String(input));
    assert.equal(url.origin + url.pathname, "https://www.reinfolib.mlit.go.jp/ex-api/external/XIT001");
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      year: "2026", quarter: "1", area: "13", priceClassification: "01", language: "ja",
    });
    assert.equal(url.href.includes(key), false);
    assert.equal(new Headers(init?.headers).get("Ocp-Apim-Subscription-Key"), key);
    assert.equal(init?.redirect, "manual");
    assert.ok(init?.signal instanceof AbortSignal);
    return json();
  } });
  assert.deepEqual(rows, [row]);
  assert.equal(calls, 1);
});

test("404 is an explicit empty quarter without parsing its body or retrying", async () => {
  let calls = 0;
  const result = await fetchQuarter("2026-Q1", key, {
    fetchImpl: async () => { calls++; return new Response("not JSON", { status: 404 }); },
    sleep: async () => assert.fail("404 must not retry"),
  });
  assert.deepEqual(result, []);
  assert.equal(calls, 1);
});

for (const [status, code] of [
  [401, "INGEST_MLIT_AUTH"], [403, "INGEST_MLIT_AUTH"], [400, "INGEST_MLIT_HTTP"],
  [302, "INGEST_MLIT_REDIRECT"], [307, "INGEST_MLIT_REDIRECT"],
] as const) {
  test(`HTTP ${status} fails once with a safe code`, async () => {
    let calls = 0;
    await assert.rejects(fetchQuarter("2026-Q1", key, {
      fetchImpl: async () => { calls++; return new Response(key, { status }); },
      sleep: async () => assert.fail("permanent failures must not retry"),
    }), { message: code });
    assert.equal(calls, 1);
  });
}

for (const [status, code] of [[429, "INGEST_MLIT_RATE_LIMIT"], [500, "INGEST_MLIT_SERVER"], [503, "INGEST_MLIT_SERVER"]] as const) {
  test(`HTTP ${status} retries at most three total attempts`, async () => {
    let calls = 0;
    const waits: number[] = [];
    await assert.rejects(fetchQuarter("2026-Q1", key, {
      fetchImpl: async () => { calls++; return new Response(key, { status }); },
      sleep: async (ms) => { waits.push(ms); },
    }), { message: code });
    assert.equal(calls, 3);
    assert.deepEqual(waits, [2000, 4000]);
  });
}

test("transient network and 429 recover within the same three-attempt budget", async () => {
  let calls = 0;
  const waits: number[] = [];
  assert.deepEqual(await fetchQuarter("2026-Q1", key, {
    fetchImpl: async () => {
      calls++;
      if (calls === 1) throw new TypeError(key);
      return calls === 2 ? new Response(key, { status: 429 }) : json();
    }, sleep: async (ms) => { waits.push(ms); },
  }), [row]);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [2000, 4000]);
});

test("network/timeout exhaustion discards the original error", async () => {
  let calls = 0;
  await assert.rejects(fetchQuarter("2026-Q1", key, {
    fetchImpl: async () => { calls++; throw new DOMException(key, "TimeoutError"); }, sleep: async () => {},
  }), { message: "INGEST_MLIT_NETWORK" });
  assert.equal(calls, 3);
});

test("interrupted response bodies are transient network failures", async () => {
  let calls = 0;
  const rows = await fetchQuarter("2026-Q1", key, {
    fetchImpl: async () => {
      calls++;
      return calls === 1 ? new Response(new ReadableStream({ start(controller) { controller.error(new Error(key)); } })) : json();
    }, sleep: async () => {},
  });
  assert.deepEqual(rows, [row]);
  assert.equal(calls, 2);
});

for (const payload of [null, [], {}, { status: "NG", data: [] }, { status: "OK", data: {} },
  { status: "OK", data: [null] }, { status: "OK", data: [{ ...row, Type: undefined }] },
  { status: "OK", data: [{ ...row, PriceCategory: "成約価格情報" }] },
  { status: "OK", data: [{ ...row, PriceCategory: "01" }] },
  { status: "OK", data: [{ ...row, Period: "2025年第1四半期" }] },
  { status: "OK", data: [{ ...row, Period: "2026-Q1" }] },
  { status: "OK", data: [{ ...row, Area: 60 }] },
]) {
  test("schema or source-identity mismatch is fatal without retry", async () => {
    let calls = 0;
    await assert.rejects(fetchQuarter("2026-Q1", key, {
      fetchImpl: async () => { calls++; return Response.json(payload); },
      sleep: async () => assert.fail("schema errors must not retry"),
    }), { message: "INGEST_MLIT_SCHEMA" });
    assert.equal(calls, 1);
  });
}

test("invalid JSON is a schema error, while valid empty and non-target Tokyo rows are accepted for domain filtering", async () => {
  await assert.rejects(fetchQuarter("2026-Q1", key, { fetchImpl: async () => new Response(key) }), { message: "INGEST_MLIT_SCHEMA" });
  assert.deepEqual(await fetchQuarter("2026-Q1", key, { fetchImpl: async () => json([]) }), []);
  const outside = { ...row, Type: "宅地(土地)", MunicipalityCode: "13201", Use: null, Area: "2000㎡以上" };
  assert.deepEqual(await fetchQuarter("2026-Q1", key, { fetchImpl: async () => json([outside]) }), [outside]);
});

test("a real redirect response never sends the API key to its destination", { timeout: 5000 }, async () => {
  let leakedRequests = 0;
  const server = createServer((req, res) => {
    if (req.url === "/sink") { leakedRequests++; res.end("unexpected"); }
    else { res.writeHead(302, { location: "/sink" }); res.end(); }
  });
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address === "object");
    await assert.rejects(fetchQuarter("2026-Q1", key, {
      fetchImpl: (_input, init) => fetch(`http://127.0.0.1:${address.port}/source`, init),
    }), { message: "INGEST_MLIT_REDIRECT" });
    assert.equal(leakedRequests, 0);
  } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
});
