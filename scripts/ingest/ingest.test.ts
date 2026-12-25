import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { quartersEndingAt } from "../../src/lib/domain/quarters.ts";
import type { IngestSnapshot } from "../../src/types/ingest.ts";
import type { Quarter } from "../../src/types/market.ts";
import { createPublisher, ingest, parseCriteria } from "./ingest.ts";

// Explicit synthetic parameters only, never production defaults.
const criteria = { housingRule: { allowedUses: ["住宅"] }, samplePolicy: { minSampleCount: 2, lowSampleThreshold: 3 } };
const options = { quarter: "2026-Q1" as Quarter, criteria, mlitApiKey: "SYNTHETIC_MLIT" };
const now = () => new Date("2026-06-15T12:00:00+09:00");
function rows(quarter: Quarter) {
  const row = { PriceCategory: "不動産取引価格情報", Type: "中古マンション等", MunicipalityCode: "13101",
    Period: `${quarter.slice(0, 4)}年第${quarter.at(-1)}四半期`, Use: "住宅", Purpose: "事務所",
    TradePrice: "60000000", Area: "60", DistrictName: "SYNTHETIC_PRIVATE_ADDRESS" };
  return [row, row, { ...row, Use: "", Purpose: "住宅" }, { ...row, Type: "宅地(土地)", MunicipalityCode: "13201" }];
}
/** Only the reference quarter has rows. */
const onlyReference: typeof fetch = async (input) =>
  Response.json({ status: "OK", data: quarterFrom(input) === options.quarter ? rows(options.quarter) : [] });
function quarterFrom(input: Parameters<typeof fetch>[0]): Quarter {
  const url = new URL(String(input));
  return `${url.searchParams.get("year")}-Q${url.searchParams.get("quarter")}` as Quarter;
}

test("sequentially collects exactly 20 quarters across six years, then publishes a complete private snapshot once", async () => {
  const fetched: Quarter[] = [], waits: number[] = [], snapshots: IngestSnapshot[] = [];
  let inFlight = 0;
  const summary = await ingest(options, {
    now, sleep: async (ms) => { waits.push(ms); },
    fetchImpl: async (input) => {
      assert.equal(++inFlight, 1);
      const quarter = quarterFrom(input);
      fetched.push(quarter);
      await Promise.resolve();
      assert.equal(snapshots.length, 0);
      inFlight--;
      return Response.json({ status: "OK", data: rows(quarter) });
    },
    publishSnapshot: async (snapshot) => {
      assert.equal(fetched.length, 20);
      snapshots.push(snapshot);
    },
  });
  assert.deepEqual(fetched, quartersEndingAt(options.quarter));
  assert.equal(new Set(fetched.map((q) => q.slice(0, 4))).size, 6);
  assert.deepEqual(waits, Array(19).fill(2000));
  assert.deepEqual(summary, { quarters: 20, receivedRows: 80, acceptedRows: 40, excludedRows: 40 });
  assert.equal(snapshots.length, 1);
  const { replacements, marketData } = snapshots[0];
  assert.deepEqual(replacements.map((p) => p.quarter), fetched);
  assert.equal(replacements.length, 20);
  assert.deepEqual(replacements[0], { source: "XIT001", quarter: fetched[0], rows: rows(fetched[0]).map((payload, i) => ({ rowOrdinal: i + 1, payload })) });
  assert.equal(marketData.collectedAt, now().toISOString());
  assert.equal(marketData.wards.flatMap((w) => w.points).length, 460);
  assert.equal(marketData.wards[0].points[19].sampleCount, 2);
  assert.equal(marketData.wards[0].points[19].status, "low_sample");
  assert.equal(marketData.wards[0].latestYoyPct, 0);
  assert.equal(JSON.stringify(marketData).includes("SYNTHETIC_PRIVATE_ADDRESS"), false);
  assert.equal(JSON.stringify(summary).includes("SYNTHETIC"), false);
});

test("older empty 404 and OK quarters are explicit replacements and null public prices", async () => {
  let calls = 0, writes = 0;
  await ingest(options, {
    now, sleep: async () => {}, fetchImpl: async (input) => ++calls % 2 ? new Response(null, { status: 404 }) : onlyReference(input),
    publishSnapshot: async (snapshot) => {
      writes++;
      assert.equal(snapshot.replacements.length, 20);
      assert.ok(snapshot.replacements.slice(0, 19).every((partition) => partition.rows.length === 0));
      assert.ok(snapshot.marketData.wards.every((ward) => ward.points.slice(0, 19).every((p) => p.status === "no_data" && p.priceYenPerM2 === null)));
    },
  });
  assert.equal(calls, 20);
  assert.equal(writes, 1);
});

for (const status of [401, 400, 429, 503, 200]) {
  test(`mid-collection failure (${status}) never invokes publish`, async () => {
    let calls = 0, writes = 0;
    await assert.rejects(ingest(options, {
      now, sleep: async () => {}, fetchImpl: async (input) => {
        calls++;
        return calls < 8 ? Response.json({ status: "OK", data: rows(quarterFrom(input)) }) : new Response("SYNTHETIC_PRIVATE", { status });
      }, publishSnapshot: async () => { writes++; },
    }));
    assert.equal(writes, 0);
    assert.equal(calls, status === 429 || status === 503 ? 10 : 8);
  });
}

test("invalid clock/aggregation fails before publishing; publish failure is never retried", async () => {
  let writes = 0;
  const dependencies = { now: () => new Date(NaN), sleep: async () => {}, fetchImpl: onlyReference,
    publishSnapshot: async () => { writes++; throw new Error("SYNTHETIC_SERVICE"); } };
  await assert.rejects(ingest(options, dependencies), { message: "INGEST_VALIDATION" });
  assert.equal(writes, 0);
  await assert.rejects(ingest(options, { ...dependencies, now }), { message: "INGEST_PUBLISH" });
  assert.equal(writes, 1);
});

test("criteria must explicitly specify exact housing values and safe ordered sample thresholds", () => {
  assert.deepEqual(parseCriteria(criteria), criteria);
  for (const invalid of [null, {}, { ...criteria, productionDefaults: true },
    { ...criteria, housingRule: {} }, { ...criteria, housingRule: { allowedUses: [] } },
    { ...criteria, housingRule: { allowedUses: ["住宅", "住宅"] } },
    { ...criteria, housingRule: { allowedUses: [" 住宅"] } },
    { ...criteria, housingRule: { allowedUses: [1] } },
    ...[undefined, { minSampleCount: 0, lowSampleThreshold: 3 }, { minSampleCount: 4, lowSampleThreshold: 3 },
      { minSampleCount: "2", lowSampleThreshold: 3 }, { minSampleCount: 2.5, lowSampleThreshold: 3 },
      { minSampleCount: 2, lowSampleThreshold: Infinity }].map((samplePolicy) => ({ ...criteria, samplePolicy })),
  ]) assert.throws(() => parseCriteria(invalid), { message: "INGEST_CRITERIA" });
});

test("invalid criteria or quarter starts no network or write", async () => {
  for (const invalid of [{ ...options, criteria: {} }, { ...options, quarter: "2026-Q5" }, { ...options, quarter: "0001-Q1" }, { ...options, mlitApiKey: "" }]) {
    await assert.rejects(ingest(invalid as typeof options, {
      fetchImpl: async () => assert.fail("must validate first"), publishSnapshot: async () => assert.fail("must not publish"),
    }));
  }
});

test("supabase-js sends one authenticated POST to apply_market_snapshot with the whole snapshot", { timeout: 5000 }, async () => {
  const requests: { url: string; method: string; authorization: string | undefined; apikey: string | undefined; body: unknown }[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    requests.push({ url: req.url!, method: req.method!, authorization: req.headers.authorization,
      apikey: req.headers.apikey as string | undefined, body: JSON.parse(Buffer.concat(chunks).toString()) });
    res.writeHead(204); res.end();
  });
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const publishSnapshot = createPublisher({ supabaseUrl: `http://127.0.0.1:${address.port}`, serviceRoleKey: "SYNTHETIC_SERVICE" });
    let snapshot: IngestSnapshot | undefined;
    await ingest(options, { now, sleep: async () => {}, fetchImpl: onlyReference,
      publishSnapshot: async (input) => { snapshot = input; await publishSnapshot(input); } });
    assert.deepEqual(requests, [{ url: "/rest/v1/rpc/apply_market_snapshot", method: "POST",
      authorization: "Bearer SYNTHETIC_SERVICE", apikey: "SYNTHETIC_SERVICE", body: { snapshot } }]);
  } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
});

for (const failure of ["network", "http", "redirect"] as const) {
  test(`publisher ${failure} failure is safe and never automatically retried`, async () => {
    let calls = 0;
    const publishSnapshot = createPublisher({ supabaseUrl: "https://synthetic.supabase.co", serviceRoleKey: "SYNTHETIC_SERVICE" }, {
      fetchImpl: async (_input, init) => {
        calls++;
        assert.equal(init?.redirect, "manual");
        if (failure === "network") throw new Error("SYNTHETIC_SERVICE");
        return new Response("SYNTHETIC_PRIVATE", { status: failure === "redirect" ? 307 : 503 });
      },
    });
    await assert.rejects(ingest(options, { now, sleep: async () => {}, fetchImpl: onlyReference, publishSnapshot }), { message: "INGEST_PUBLISH" });
    assert.equal(calls, 1);
  });
}

test("a reference quarter without any source rows never replaces published data", async () => {
  for (const empty of [() => new Response(null, { status: 404 }), () => Response.json({ status: "OK", data: [] })]) {
    let published = 0;
    await assert.rejects(ingest(options, {
      now, sleep: async () => {}, fetchImpl: async () => empty(), publishSnapshot: async () => { published++; },
    }), { message: "INGEST_REFERENCE_EMPTY" });
    assert.equal(published, 0);
  }
});
