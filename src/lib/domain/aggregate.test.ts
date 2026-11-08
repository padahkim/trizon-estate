import { execFileSync } from "node:child_process";
import { describe, expect, expectTypeOf, test } from "vitest";
import type { MarketData, Quarter, SamplePolicy, WardCode } from "../../types/market";
import type { AggregationMetadata, IngestSnapshot, NormalizedTransaction, QuarterPartition } from "../../types/ingest";
import { aggregateMarket, median } from "./aggregate";
import { normalizeTransactions } from "./normalize";
import { parseMarketData } from "./market-schema";
import { quartersEndingAt } from "./quarters";
import { WARD_CODES } from "./wards";

const metadata: AggregationMetadata = { referenceQuarter: "2026-Q1", collectedAt: "2026-06-15T12:00:00+09:00" };
// Test parameters only. These are not agreed production thresholds.
const policy: SamplePolicy = { minSampleCount: 10, lowSampleThreshold: 30 };

function partitions(): QuarterPartition[] {
  return quartersEndingAt(metadata.referenceQuarter).map((quarter) => ({ source: "XIT001", quarter, transactions: [] }));
}

function transactions(quarter: Quarter, prices: readonly number[], wardCode: WardCode = "13101"): NormalizedTransaction[] {
  return prices.map((priceYenPerM2, index) => ({
    rowOrdinal: index + 1, quarter, wardCode, tradePriceYen: priceYenPerM2 * 10, areaM2: 10, priceYenPerM2,
  }));
}

function fill(partition: QuarterPartition, count: number, price = 800_000) {
  partition.transactions = transactions(partition.quarter, Array.from({ length: count }, () => price));
}

test("pure domain entry points load in a normal Node CLI without web-only modules", () => {
  const aggregateUrl = new URL("./aggregate.ts", import.meta.url).href;
  const normalizeUrl = new URL("./normalize.ts", import.meta.url).href;
  const output = execFileSync(process.execPath, ["--input-type=module", "-e",
    `import { aggregateMarket } from ${JSON.stringify(aggregateUrl)}; import { normalizeTransactions } from ${JSON.stringify(normalizeUrl)}; process.stdout.write(typeof aggregateMarket + ':' + typeof normalizeTransactions);`,
  ], { encoding: "utf8" });
  expect(output).toBe("function:function");
});

describe("median", () => {
  test.each([
    [[], null], [[5], 5], [[100, 3, 20], 20], [[100, 20, 3, 10], 15],
    [[7, 7, 7, 7], 7], [[-10, 10], 0], [[0.1, 0.2], 0.15000000000000002],
    [[Number.MAX_VALUE, Number.MAX_VALUE], Number.MAX_VALUE],
    [[-Number.MAX_VALUE, Number.MAX_VALUE], 0], [[Number.MIN_VALUE, Number.MIN_VALUE], Number.MIN_VALUE],
  ] as const)("computes %j as %s without mutating the input", (values, expected) => {
    const input = Object.freeze([...values]);
    expect(median(input)).toBe(expected);
    expect(input).toEqual(values);
  });

  test.each([[NaN], [Infinity], [-Infinity], [1, NaN], new Array<number>(2)].map((values) => ({ values })))("rejects nonfinite or sparse input $values", ({ values }) => {
    expect(() => median(values)).toThrow(TypeError);
  });
});

test("aggregate and private publish payload have separate contracts", () => {
  expectTypeOf(aggregateMarket).parameters.toEqualTypeOf<[QuarterPartition[], AggregationMetadata, SamplePolicy]>();
  expectTypeOf(aggregateMarket).returns.toEqualTypeOf<MarketData>();
  const snapshot: IngestSnapshot = {
    replacements: [{ source: "XIT001", quarter: metadata.referenceQuarter, rows: [
      { rowOrdinal: 1, payload: { DistrictName: "SYNTHETIC_PRIVATE_ADDRESS" } },
      { rowOrdinal: 2, payload: { DistrictName: "SYNTHETIC_PRIVATE_ADDRESS" } },
    ] }],
    marketData: aggregateMarket(partitions(), metadata, policy),
  };
  expect(snapshot.replacements[0].rows).toHaveLength(2);
  expect(JSON.stringify(snapshot.marketData)).not.toContain("PRIVATE");
  expect(snapshot.marketData).not.toHaveProperty("replacements");
});

test("requires all 20 source partitions, including explicit empty quarters, and fills 23×20 points", () => {
  const input = partitions().reverse();
  const before = structuredClone(input);
  const result = aggregateMarket(input, metadata, policy);
  expect(result).toEqual(parseMarketData(result));
  expect(result.wards.map((ward) => ward.wardCode)).toEqual(WARD_CODES);
  expect(result.wards.flatMap((ward) => ward.points)).toHaveLength(460);
  expect(result).toMatchObject({ ...metadata, ...policy });
  for (const ward of result.wards) {
    expect(ward.points.map((point) => point.quarter)).toEqual(quartersEndingAt(metadata.referenceQuarter));
    expect(new Set(ward.points.map((point) => point.quarter.slice(0, 4))).size).toBe(6);
    expect(ward.points.every((point) => point.status === "no_data" && point.sampleCount === 0 && point.priceYenPerM2 === null)).toBe(true);
    expect(ward).toMatchObject({ latestYoyPct: null, yoyStatus: "missing_current" });
  }
  expect(input).toEqual(before);
});

test.each([
  [0, "no_data", null], [1, "insufficient_sample", null], [9, "insufficient_sample", null],
  [10, "low_sample", 800_000], [29, "low_sample", 800_000], [30, "ok", 800_000],
] as const)("honors sample boundary %s → %s and preserves unavailable prices", (count, status, priceYenPerM2) => {
  const input = partitions();
  fill(input[19], count);
  const result = aggregateMarket(input, metadata, policy);
  expect(result.wards[0].points[19]).toEqual({ quarter: metadata.referenceQuarter, sampleCount: count, status, priceYenPerM2 });
  expect(result.wards[1].points[19]).toMatchObject({ sampleCount: 0, status: "no_data", priceYenPerM2: null });
});

test("uses different explicit thresholds, including an empty low-sample band", () => {
  const input = partitions();
  fill(input[19], 2);
  expect(aggregateMarket(input, metadata, { minSampleCount: 2, lowSampleThreshold: 2 }).wards[0].points[19].status).toBe("ok");
  expect(aggregateMarket(input, metadata, { minSampleCount: 2, lowSampleThreshold: 4 }).wards[0].points[19].status).toBe("low_sample");
  expect(aggregateMarket(input, metadata, { minSampleCount: 3, lowSampleThreshold: 4 }).wards[0].points[19].priceYenPerM2).toBeNull();
});

test("takes the median of individual price/area ratios, preserving duplicates and precision", () => {
  const input = partitions();
  const raw = (TradePrice: string, Area: string) => ({
    PriceCategory: "不動産取引価格情報", Type: "中古マンション等", MunicipalityCode: "13101",
    Period: "2026年第1四半期", Use: "合成住宅用途", TradePrice, Area, DistrictName: "SYNTHETIC_PRIVATE_ADDRESS",
  });
  input[19].transactions = normalizeTransactions([
    raw("100", "1"), raw("100", "1"), raw("300", "10"), raw("50", "7"),
  ], input[19].quarter, { allowedUses: ["合成住宅用途"] }).transactions;
  const result = aggregateMarket(input, metadata, { minSampleCount: 1, lowSampleThreshold: 1 });
  expect(result.wards[0].points[19]).toMatchObject({ sampleCount: 4, priceYenPerM2: 65 });
  input[19].transactions = input[19].transactions.slice(1);
  expect(aggregateMarket(input, metadata, { minSampleCount: 1, lowSampleThreshold: 1 }).wards[0].points[19].priceYenPerM2).toBe(30);
  input[19].transactions = input[19].transactions.slice(2);
  expect(aggregateMarket(input, metadata, { minSampleCount: 1, lowSampleThreshold: 1 }).wards[0].points[19].priceYenPerM2).toBe(50 / 7);
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|transactions|tradePriceYen|areaM2|rowOrdinal|replacements/);
});

test("does not mix prices across wards or quarters", () => {
  const input = partitions();
  input[0].transactions = transactions(input[0].quarter, [100], "13123");
  input[19].transactions = [...transactions(input[19].quarter, [200]),
    { ...transactions(input[19].quarter, [300], "13123")[0], rowOrdinal: 2 }];
  const result = aggregateMarket(input, metadata, { minSampleCount: 1, lowSampleThreshold: 1 });
  expect(result.wards[0].points[0].priceYenPerM2).toBeNull();
  expect(result.wards[0].points[19].priceYenPerM2).toBe(200);
  expect(result.wards[22].points[0].priceYenPerM2).toBe(100);
  expect(result.wards[22].points[19].priceYenPerM2).toBe(300);
});

test.each([[1_000_000, 25], [600_000, -25], [800_000, 0]] as const)("compares exactly four quarters earlier: %s → %s%%", (current, expected) => {
  const input = partitions();
  fill(input[15], 10, 800_000); // low_sample remains publishable.
  fill(input[18], 30, 500_000); // Previous quarter is not the comparison.
  fill(input[19], 30, current);
  expect(aggregateMarket(input, metadata, policy).wards[0]).toMatchObject({ latestYoyPct: expected, yoyStatus: "ok" });
});

test.each([
  [0, 30, "missing_current"], [9, 30, "missing_current"], [30, 0, "missing_prior"],
  [30, 9, "missing_prior"], [0, 0, "missing_current"], [9, 9, "missing_current"],
] as const)("preserves unavailable YoY for current %s and prior %s", (currentCount, priorCount, yoyStatus) => {
  const input = partitions();
  fill(input[0], 30); // Earlier valid history is retained independently.
  fill(input[15], priorCount);
  fill(input[19], currentCount);
  const ward = aggregateMarket(input, metadata, policy).wards[0];
  expect(ward).toMatchObject({ latestYoyPct: null, yoyStatus });
  expect(ward.points[0].priceYenPerM2).toBe(800_000);
});

describe("invalid inputs fail before a publishable snapshot is returned", () => {
  test.each([
    undefined, {}, { minSampleCount: 0, lowSampleThreshold: 30 }, { minSampleCount: 10, lowSampleThreshold: 9 },
    { minSampleCount: 1.5, lowSampleThreshold: 30 }, { minSampleCount: 1, lowSampleThreshold: Infinity },
    { minSampleCount: 1, lowSampleThreshold: Number.MAX_SAFE_INTEGER + 1 },
  ])("rejects missing or invalid explicit sample policy %j", (invalid) => {
    expect(() => aggregateMarket(partitions(), metadata, invalid as SamplePolicy)).toThrow(TypeError);
  });

  const invalidPartitions: [string, (input: QuarterPartition[]) => void][] = [
    ["missing partition", (p) => { p.pop(); }],
    ["extra partition", (p) => { p.push(p[0]); }],
    ["duplicate quarter", (p) => { p[1] = { ...p[0] }; }],
    ["outside range", (p) => { p[0].quarter = "2020-Q1"; }],
    ["wrong source", (p) => { Object.assign(p[0], { source: "OTHER" }); }],
    ["sparse partition", (p) => { delete p[0]; }],
    ["missing transactions", (p) => { Reflect.deleteProperty(p[0], "transactions"); }],
    ["sparse transaction", (p) => { p[0].transactions = new Array(1); }],
    ["transaction quarter mismatch", (p) => { fill(p[0], 1); p[0].transactions[0].quarter = p[1].quarter; }],
    ["invalid ward", (p) => { fill(p[0], 1); Object.assign(p[0].transactions[0], { wardCode: "13201" }); }],
    ["nonpositive price", (p) => { fill(p[0], 1); p[0].transactions[0].tradePriceYen = 0; }],
    ["infinite area", (p) => { fill(p[0], 1); p[0].transactions[0].areaM2 = Infinity; }],
    ["nonfinite unit price", (p) => { fill(p[0], 1); p[0].transactions[0].priceYenPerM2 = NaN; }],
    ["inconsistent unit price", (p) => { fill(p[0], 1); p[0].transactions[0].priceYenPerM2 = 1; }],
    ["invalid ordinal", (p) => { fill(p[0], 1); p[0].transactions[0].rowOrdinal = 0; }],
    ["duplicate ordinal", (p) => { fill(p[0], 2); p[0].transactions[1].rowOrdinal = 1; }],
  ];
  test.each(invalidPartitions)("rejects %s", (_, mutate) => {
    const input = partitions();
    mutate(input);
    expect(() => aggregateMarket(input, metadata, policy)).toThrow(TypeError);
  });

  test.each([
    { referenceQuarter: "2026-Q5" }, { referenceQuarter: "0001-Q1" },
    { collectedAt: "2026-06-15" }, { collectedAt: "2026-02-30T00:00:00Z" },
  ])("rejects invalid aggregation metadata %j", (patch) => {
    expect(() => aggregateMarket(partitions(), { ...metadata, ...patch } as AggregationMetadata, policy)).toThrow(TypeError);
  });

  test("rejects an unrepresentable YoY rather than emitting infinity", () => {
    const input = partitions();
    input[15].transactions = [{ rowOrdinal: 1, quarter: input[15].quarter, wardCode: "13101", tradePriceYen: 1e-300, areaM2: 1, priceYenPerM2: 1e-300 }];
    input[19].transactions = [{ rowOrdinal: 1, quarter: input[19].quarter, wardCode: "13101", tradePriceYen: 1e300, areaM2: 1, priceYenPerM2: 1e300 }];
    expect(() => aggregateMarket(input, metadata, { minSampleCount: 1, lowSampleThreshold: 1 })).toThrow(TypeError);
  });
});
