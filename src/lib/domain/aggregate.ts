import type { MarketData, Quarter, QuarterPoint, SamplePolicy, WardCode, WardMarket } from "../../types/market";
import type { AggregationMetadata, NormalizedTransaction, QuarterPartition } from "../../types/ingest";
import { parseMarketData } from "./market-schema.ts";
import { quartersEndingAt } from "./quarters.ts";
import { isWardCode, WARD_CODES } from "./wards.ts";

/** Numeric median on a copy. Empty input remains null; nonfinite values are errors. */
export function median(values: readonly number[]): number | null {
  const sorted = Array.from(values);
  if (sorted.some((value) => typeof value !== "number" || !Number.isFinite(value))) {
    throw new TypeError("Invalid median values");
  }
  if (sorted.length === 0) return null;
  sorted.sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2) return sorted[middle];
  const lower = sorted[middle - 1], upper = sorted[middle];
  // Avoid overflow of equal large values and underflow of equal subnormal values.
  return lower < 0 && upper > 0 ? (lower + upper) / 2 : lower + (upper - lower) / 2;
}

function invalid(): never {
  // Never echo source rows or untrusted values into errors/logs.
  throw new TypeError("Invalid aggregation input");
}

function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function validateTransaction(transaction: NormalizedTransaction, quarter: Quarter, ordinals: Set<number>): void {
  if (!transaction || transaction.quarter !== quarter || !isWardCode(transaction.wardCode)
    || !Number.isSafeInteger(transaction.rowOrdinal) || transaction.rowOrdinal < 1 || ordinals.has(transaction.rowOrdinal)
    || !positive(transaction.tradePriceYen) || !positive(transaction.areaM2) || !positive(transaction.priceYenPerM2)
    || transaction.priceYenPerM2 !== transaction.tradePriceYen / transaction.areaM2) invalid();
  ordinals.add(transaction.rowOrdinal);
}

function aggregatePoint(quarter: Quarter, prices: number[], policy: SamplePolicy): QuarterPoint {
  const sampleCount = prices.length;
  if (sampleCount === 0) return { quarter, sampleCount, status: "no_data", priceYenPerM2: null };
  if (sampleCount < policy.minSampleCount) return { quarter, sampleCount, status: "insufficient_sample", priceYenPerM2: null };
  const priceYenPerM2 = median(prices);
  if (priceYenPerM2 === null) invalid();
  return { quarter, sampleCount, status: sampleCount < policy.lowSampleThreshold ? "low_sample" : "ok", priceYenPerM2 };
}

/** Complete source-quarter input only; caller must provide the publication policy. */
export function aggregateMarket(partitions: QuarterPartition[], metadata: AggregationMetadata, samplePolicy: SamplePolicy): MarketData {
  if (!metadata || !samplePolicy || !Number.isSafeInteger(samplePolicy.minSampleCount) || samplePolicy.minSampleCount < 1
    || !Number.isSafeInteger(samplePolicy.lowSampleThreshold) || samplePolicy.lowSampleThreshold < samplePolicy.minSampleCount) invalid();
  const quarters = quartersEndingAt(metadata.referenceQuarter);
  if (!Array.isArray(partitions) || partitions.length !== quarters.length) invalid();
  const grouped = new Map<Quarter, Map<WardCode, number[]>>();
  for (const partition of partitions) {
    if (!partition || partition.source !== "XIT001" || !quarters.includes(partition.quarter)
      || grouped.has(partition.quarter) || !Array.isArray(partition.transactions)) invalid();
    const wardPrices = new Map<WardCode, number[]>();
    const ordinals = new Set<number>();
    for (const transaction of partition.transactions) {
      validateTransaction(transaction, partition.quarter, ordinals);
      const prices = wardPrices.get(transaction.wardCode) ?? [];
      prices.push(transaction.priceYenPerM2);
      wardPrices.set(transaction.wardCode, prices);
    }
    grouped.set(partition.quarter, wardPrices);
  }

  const wards: WardMarket[] = WARD_CODES.map((wardCode) => {
    const points = quarters.map((quarter) => aggregatePoint(quarter, grouped.get(quarter)?.get(wardCode) ?? [], samplePolicy));
    const current = points[19].priceYenPerM2, prior = points[15].priceYenPerM2;
    return {
      wardCode, points,
      latestYoyPct: current === null || prior === null ? null : (current - prior) / prior * 100,
      yoyStatus: current === null ? "missing_current" : prior === null ? "missing_prior" : "ok",
    };
  });
  // Reuse the public contract for metadata, finite YoY, and allowlisted output fields.
  return parseMarketData({
    referenceQuarter: metadata.referenceQuarter, collectedAt: metadata.collectedAt,
    minSampleCount: samplePolicy.minSampleCount, lowSampleThreshold: samplePolicy.lowSampleThreshold, wards,
  });
}
