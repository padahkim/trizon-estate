import { describe, expect, expectTypeOf, test } from "vitest";
import type { HousingRule, MarketData, MarketResult, QuarterPoint, SamplePolicy, WardCode } from "../../types/market";
import { parseMarketData } from "./market-schema";
import { quartersEndingAt } from "./quarters";

// Independent synthetic input, with deliberately non-proposed sample thresholds.
function validData(): MarketData {
  return {
    referenceQuarter: "2026-Q1", collectedAt: "2026-06-15T12:34:56+09:00",
    minSampleCount: 4, lowSampleThreshold: 9,
    wards: Array.from({ length: 23 }, (_, i) => ({
      wardCode: String(13101 + i) as WardCode,
      points: quartersEndingAt("2026-Q1").map((quarter) => ({
        quarter, status: "ok", sampleCount: 9, priceYenPerM2: 800_000,
      })),
      latestYoyPct: 0, yoyStatus: "ok",
    })),
  };
}

test("public types require explicit policies and distinguish success, empty, and unavailable", () => {
  expectTypeOf<SamplePolicy>().toEqualTypeOf<{ minSampleCount: number; lowSampleThreshold: number }>();
  expectTypeOf<HousingRule>().toEqualTypeOf<{ allowedUses: readonly string[] }>();
  const results: MarketResult[] = [
    { marketData: validData(), error: null }, { marketData: null, error: null },
    { marketData: null, error: "unavailable" },
  ];
  expect(results).toHaveLength(3);
  expectTypeOf(parseMarketData).returns.toEqualTypeOf<MarketData>();
});

test("accepts complete data with genuine zero YoY and preserves yen/m² without rounding", () => {
  const input = validData();
  input.wards[0].points.forEach((point) => { point.priceYenPerM2 = 812_345.6789; });
  input.wards.reverse(); // Only points require chronological order; ward order is immaterial.
  const parsed = parseMarketData(input);
  expect(parsed).toEqual(input);
  expect(parsed.wards.at(-1)?.latestYoyPct).toBe(0);
});

test.each(["2024-02-29T23:59:59Z", "2026-01-01T00:00:00.123456-05:30"])("accepts a zoned ISO timestamp %s", (collectedAt) => {
  expect(parseMarketData({ ...validData(), collectedAt }).collectedAt).toBe(collectedAt);
});

test("returns only public fields in fresh objects, excluding unknown raw/DB fields", () => {
  const input = validData();
  Object.assign(input, { rawTransactions: ["synthetic-private-row"], dbClient: {} });
  Object.assign(input.wards[0], { privateField: "synthetic-private-ward" });
  Object.assign(input.wards[0].points[0], { privateField: "synthetic-private-point" });
  const parsed = parseMarketData(input);
  expect(JSON.stringify(parsed)).not.toContain("private");
  expect(parsed).not.toHaveProperty("rawTransactions");
  expect(parsed).not.toHaveProperty("dbClient");
  parsed.wards[0].points[0].sampleCount = 99;
  expect(input.wards[0].points[0].sampleCount).toBe(9);
});

describe("sample counts and status are validated against explicit metadata", () => {
  test.each([
    [0, "no_data", null], [1, "insufficient_sample", null], [3, "insufficient_sample", null],
    [4, "low_sample", 700_000], [8, "low_sample", 700_000], [9, "ok", 700_000],
  ] as const)("accepts count %s with %s", (sampleCount, status, priceYenPerM2) => {
    const input = validData();
    Object.assign(input.wards[0].points[0], { sampleCount, status, priceYenPerM2 });
    expect(parseMarketData(input).wards[0].points[0]).toMatchObject({ sampleCount, status, priceYenPerM2 });
  });

  test("permits equal thresholds with no low-sample band", () => {
    expect(parseMarketData({ ...validData(), minSampleCount: 9 }).minSampleCount).toBe(9);
  });

  test.each([
    { sampleCount: 0, status: "ok" }, { sampleCount: 0, status: "insufficient_sample", priceYenPerM2: null },
    { sampleCount: 1, status: "no_data", priceYenPerM2: null }, { sampleCount: 3, status: "low_sample" },
    { sampleCount: 4, status: "insufficient_sample", priceYenPerM2: null }, { sampleCount: 9, status: "low_sample" },
    { sampleCount: 8, status: "ok" }, { sampleCount: -1 }, { sampleCount: 4.5 },
    { sampleCount: Infinity }, { sampleCount: Number.MAX_SAFE_INTEGER + 1 }, { sampleCount: "9" },
    { priceYenPerM2: null }, { priceYenPerM2: 0 }, { priceYenPerM2: -100 },
    { priceYenPerM2: Infinity }, { priceYenPerM2: NaN }, { priceYenPerM2: "800000" },
    { status: "unknown" }, { status: "no_data", sampleCount: 0 },
    { status: "insufficient_sample", sampleCount: 3 },
  ])("rejects inconsistent or nonnumeric point %j", (patch) => {
    const input = validData();
    Object.assign(input.wards[0].points[0], patch);
    expect(() => parseMarketData(input)).toThrow(TypeError);
  });
});

describe("snapshot structure and metadata", () => {
  const mutations: [string, (data: MarketData) => void][] = [
    ["missing ward", (d) => { d.wards.pop(); }],
    ["extra ward", (d) => { d.wards.push(d.wards[0]); }],
    ["duplicate ward", (d) => { d.wards[1].wardCode = d.wards[0].wardCode; }],
    ["outside ward", (d) => { Object.assign(d.wards[0], { wardCode: "13124" }); }],
    ["numeric ward", (d) => { Object.assign(d.wards[0], { wardCode: 13101 }); }],
    ["missing point", (d) => { d.wards[0].points.pop(); }],
    ["extra point", (d) => { d.wards[0].points.push(d.wards[0].points[0]); }],
    ["duplicate quarter", (d) => { d.wards[0].points[1].quarter = d.wards[0].points[0].quarter; }],
    ["unordered points", (d) => { d.wards[0].points.reverse(); }],
    ["different reference end", (d) => { d.referenceQuarter = "2026-Q2"; }],
    ["malformed reference", (d) => { Object.assign(d, { referenceQuarter: "2026-Q5" }); }],
    ["malformed point quarter", (d) => { Object.assign(d.wards[0].points[0], { quarter: "2021-Q01" }); }],
    ["sparse ward array", (d) => { delete d.wards[0]; }],
    ["sparse point array", (d) => { delete d.wards[0].points[0]; }],
    ["missing policy", (d) => { Reflect.deleteProperty(d, "minSampleCount"); }],
    ["missing low threshold", (d) => { Reflect.deleteProperty(d, "lowSampleThreshold"); }],
    ["zero minimum", (d) => { d.minSampleCount = 0; }],
    ["fractional minimum", (d) => { d.minSampleCount = 1.5; }],
    ["reversed thresholds", (d) => { d.lowSampleThreshold = 3; }],
    ["infinite threshold", (d) => { d.lowSampleThreshold = Infinity; }],
    ["unsafe threshold", (d) => { d.lowSampleThreshold = Number.MAX_SAFE_INTEGER + 1; }],
  ];
  test.each(mutations)("rejects %s", (_, mutate) => {
    const input = validData();
    mutate(input);
    expect(() => parseMarketData(input)).toThrow(TypeError);
  });

  test.each([null, undefined, [], {}, "data", 0, { ...validData(), wards: null }])("rejects malformed root %j", (input) => {
    expect(() => parseMarketData(input)).toThrow(TypeError);
  });

  test.each([
    "2026-01-01", "2026-01-01T00:00:00", "2026-02-29T00:00:00Z", "2024-02-30T00:00:00Z",
    "2026-13-01T00:00:00Z", "2026-04-31T00:00:00Z", "2026-01-01T24:00:00Z",
    "2026-01-01T12:60:00Z", "2026-01-01T12:00:60Z", "2026-01-01T00:00:00+24:00",
    "2026-01-01T00:00:00+09:60", "2026-01-01T00:00:00Z\n", "invalid", null,
  ])("rejects invalid or unzoned collection time %j", (collectedAt) => {
    expect(() => parseMarketData({ ...validData(), collectedAt })).toThrow(TypeError);
  });
});

describe("latest year-on-year consistency", () => {
  test.each([[1_000_000, 25], [600_000, -25], [800_000, 0]] as const)("validates current price %s and YoY %s", (priceYenPerM2, latestYoyPct) => {
    const input = validData();
    input.wards[0].points[19].priceYenPerM2 = priceYenPerM2;
    input.wards[0].latestYoyPct = latestYoyPct;
    expect(parseMarketData(input).wards[0].latestYoyPct).toBe(latestYoyPct);
  });

  test("allows normal floating point differences, but not display rounding", () => {
    const input = validData();
    input.wards[0].points[19].priceYenPerM2 = 810_000;
    input.wards[0].latestYoyPct = (810_000 / 800_000 - 1) * 100;
    expect(() => parseMarketData(input)).not.toThrow();
    input.wards[0].latestYoyPct = 1.3;
    expect(() => parseMarketData(input)).toThrow(TypeError);
  });

  test.each(["missing_current", "missing_prior"] as const)("preserves null for %s", (yoyStatus) => {
    const input = validData();
    const ward = input.wards[0];
    const index = yoyStatus === "missing_current" ? 19 : 15;
    ward.points[index] = { ...ward.points[index], status: "no_data", sampleCount: 0, priceYenPerM2: null };
    Object.assign(ward, { latestYoyPct: null, yoyStatus });
    expect(parseMarketData(input).wards[0]).toMatchObject({ latestYoyPct: null, yoyStatus });
    ward.latestYoyPct = 0;
    expect(() => parseMarketData(input)).toThrow(TypeError);
  });

  test("uses missing_current when both comparison points are unavailable", () => {
    const input = validData();
    for (const index of [15, 19]) {
      input.wards[0].points[index] = { ...input.wards[0].points[index], status: "insufficient_sample", sampleCount: 2, priceYenPerM2: null };
    }
    Object.assign(input.wards[0], { latestYoyPct: null, yoyStatus: "missing_current" });
    expect(() => parseMarketData(input)).not.toThrow();
    input.wards[0].yoyStatus = "missing_prior";
    expect(() => parseMarketData(input)).toThrow(TypeError);
  });

  test.each([
    { latestYoyPct: null }, { latestYoyPct: NaN }, { latestYoyPct: Infinity },
    { latestYoyPct: "0" }, { latestYoyPct: 1 }, { yoyStatus: "missing_prior", latestYoyPct: null },
    { yoyStatus: "missing_current", latestYoyPct: null }, { yoyStatus: "other" },
  ])("rejects invalid comparison %j", (patch) => {
    const input = validData();
    Object.assign(input.wards[0], patch);
    expect(() => parseMarketData(input)).toThrow(TypeError);
  });
});

test("schema errors do not include unknown input values", () => {
  expect(() => parseMarketData({ referenceQuarter: "synthetic-private-input" })).toThrow(/^Invalid MarketData:/);
  try { parseMarketData({ referenceQuarter: "synthetic-private-input" }); }
  catch (error) { expect(String(error)).not.toContain("synthetic-private-input"); }
});

// Compile-time nullability remains part of the public contract.
expectTypeOf<Extract<QuarterPoint, { status: "no_data" | "insufficient_sample" }>["priceYenPerM2"]>().toEqualTypeOf<null>();
