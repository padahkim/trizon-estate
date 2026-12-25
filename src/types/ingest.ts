import type { MarketData, Quarter, WardCode } from "./market";

/** Operator/domain contracts only; never attach these to the public MarketData. */
export type TransactionSource = "XIT001";

export interface NormalizedTransaction {
  /** One-based position in the source quarter, including positions of excluded rows. */
  rowOrdinal: number;
  quarter: Quarter;
  wardCode: WardCode;
  tradePriceYen: number;
  areaM2: number;
  priceYenPerM2: number;
}

/** Each rejected row is counted once, under its first failed check. */
export type ExclusionReason =
  | "invalid_row" | "wrong_category" | "wrong_type" | "invalid_ward" | "wrong_period"
  | "disallowed_use" | "invalid_trade_price" | "invalid_area" | "invalid_unit_price";

export interface NormalizationResult {
  transactions: NormalizedTransaction[];
  excluded: Record<ExclusionReason, number>;
}

/** Exactly one partition per requested source/quarter; empty quarters are explicit. */
export interface QuarterPartition {
  source: TransactionSource;
  quarter: Quarter;
  transactions: readonly NormalizedTransaction[];
}

export interface AggregationMetadata {
  referenceQuarter: Quarter;
  collectedAt: string;
}

/** Private original rows are keyed by source, quarter and ordinal, never price/area. */
export interface SourceQuarterReplacement {
  source: TransactionSource;
  quarter: Quarter;
  rows: readonly { rowOrdinal: number; payload: Record<string, unknown> }[];
}

/** Future single write RPC input: 20 explicit replacements and one public snapshot. */
export interface IngestSnapshot {
  replacements: SourceQuarterReplacement[];
  marketData: MarketData;
}
