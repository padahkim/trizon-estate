import type { MarketData, Quarter, QuarterPoint, SamplePolicy, WardCode, WardMarket, YoyStatus } from "../../types/market";
import { isQuarter, quartersEndingAt } from "./quarters.ts";
import { isWardCode, WARD_CODES } from "./wards.ts";

function invalid(path: string): never {
  // Field paths only: never include untrusted payloads in errors or logs.
  throw new TypeError(`Invalid MarketData: ${path}`);
}

function record(input: unknown, path: string): Record<string, unknown> {
  if (input === null || typeof input !== "object" || Array.isArray(input)) invalid(path);
  return input as Record<string, unknown>;
}

function positiveInteger(input: unknown): input is number {
  return typeof input === "number" && Number.isSafeInteger(input) && input > 0;
}

function zonedTimestamp(input: unknown): input is string {
  if (typeof input !== "string") return false;
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(input);
  if (!parts) return false;
  const [, y, m, d, h, min, s, offsetH = "0", offsetM = "0"] = parts;
  const year = Number(y), month = Number(m), day = Number(d);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1]
    && Number(h) <= 23 && Number(min) <= 59 && Number(s) <= 59
    && Number(offsetH) <= 23 && Number(offsetM) <= 59 && Number.isFinite(Date.parse(input));
}

function parsePoint(input: unknown, quarter: Quarter, policy: SamplePolicy, path: string): QuarterPoint {
  const point = record(input, path);
  if (point.quarter !== quarter) invalid(`${path}.quarter`);
  const count = point.sampleCount;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) invalid(`${path}.sampleCount`);
  const status = count === 0 ? "no_data"
    : count < policy.minSampleCount ? "insufficient_sample"
    : count < policy.lowSampleThreshold ? "low_sample" : "ok";
  if (point.status !== status) invalid(`${path}.status`);
  if (status === "no_data" || status === "insufficient_sample") {
    if (point.priceYenPerM2 !== null) invalid(`${path}.priceYenPerM2`);
    return { quarter, sampleCount: count, status, priceYenPerM2: null };
  }
  const price = point.priceYenPerM2;
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) invalid(`${path}.priceYenPerM2`);
  return { quarter, sampleCount: count, status, priceYenPerM2: price };
}

function parseWard(input: unknown, quarters: Quarter[], policy: SamplePolicy, path: string): WardMarket {
  const ward = record(input, path);
  if (!isWardCode(ward.wardCode)) invalid(`${path}.wardCode`);
  const inputPoints = ward.points;
  if (!Array.isArray(inputPoints) || inputPoints.length !== quarters.length) invalid(`${path}.points`);
  const points = quarters.map((quarter, index) => parsePoint(inputPoints[index], quarter, policy, `${path}.points[${index}]`));
  const current = points[19].priceYenPerM2;
  const prior = points[15].priceYenPerM2;
  const yoyStatus: YoyStatus = current === null ? "missing_current" : prior === null ? "missing_prior" : "ok";
  if (ward.yoyStatus !== yoyStatus) invalid(`${path}.yoyStatus`);
  let latestYoyPct: number | null = null;
  if (current === null || prior === null) {
    if (ward.latestYoyPct !== null) invalid(`${path}.latestYoyPct`);
  } else {
    const expected = (current - prior) / prior * 100;
    const actual = ward.latestYoyPct;
    if (typeof actual !== "number" || !Number.isFinite(actual) || !Number.isFinite(expected)) invalid(`${path}.latestYoyPct`);
    // Accept arithmetic floating point drift, never display-rounded percentages.
    const tolerance = Number.EPSILON * 128 * Math.max(1, Math.abs(expected), Math.abs(actual));
    if (Math.abs(actual - expected) > tolerance) invalid(`${path}.latestYoyPct`);
    latestYoyPct = actual;
  }
  return { wardCode: ward.wardCode, points, latestYoyPct, yoyStatus };
}

/** Validates a whole public snapshot, returning only fresh, allowlisted fields. */
export function parseMarketData(input: unknown): MarketData {
  const data = record(input, "root");
  if (!isQuarter(data.referenceQuarter)) invalid("referenceQuarter");
  let quarters: Quarter[];
  try { quarters = quartersEndingAt(data.referenceQuarter); }
  catch { invalid("referenceQuarter"); }
  if (!zonedTimestamp(data.collectedAt)) invalid("collectedAt");
  if (!positiveInteger(data.minSampleCount)) invalid("minSampleCount");
  if (!positiveInteger(data.lowSampleThreshold) || data.lowSampleThreshold < data.minSampleCount) invalid("lowSampleThreshold");
  const policy: SamplePolicy = { minSampleCount: data.minSampleCount, lowSampleThreshold: data.lowSampleThreshold };
  if (!Array.isArray(data.wards) || data.wards.length !== WARD_CODES.length) invalid("wards");
  const seen = new Set<WardCode>();
  const wards = Array.from(data.wards, (inputWard, index) => {
    const ward = parseWard(inputWard, quarters, policy, `wards[${index}]`);
    if (seen.has(ward.wardCode)) invalid(`wards[${index}].wardCode`);
    seen.add(ward.wardCode);
    return ward;
  });
  return { referenceQuarter: data.referenceQuarter, collectedAt: data.collectedAt, ...policy, wards };
}
