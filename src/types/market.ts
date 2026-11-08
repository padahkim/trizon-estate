/** Runtime validation additionally enforces a four-digit Gregorian year. */
export type Quarter = `${number}-Q${1 | 2 | 3 | 4}`;

export type WardCode =
  | "13101" | "13102" | "13103" | "13104" | "13105" | "13106"
  | "13107" | "13108" | "13109" | "13110" | "13111" | "13112"
  | "13113" | "13114" | "13115" | "13116" | "13117" | "13118"
  | "13119" | "13120" | "13121" | "13122" | "13123";

export type PointStatus = "ok" | "low_sample" | "insufficient_sample" | "no_data";
export type YoyStatus = "ok" | "missing_current" | "missing_prior";

/** Required caller-supplied policy; no production thresholds have been chosen. */
export interface SamplePolicy {
  minSampleCount: number;
  lowSampleThreshold: number;
}

/** Exact accepted Use values. Purpose is never a substitute for Use. */
export interface HousingRule {
  allowedUses: readonly string[];
}

export type QuarterPoint = {
  quarter: Quarter;
  sampleCount: number;
} & (
  | { status: "ok" | "low_sample"; priceYenPerM2: number }
  | { status: "insufficient_sample" | "no_data"; priceYenPerM2: null }
);

export interface WardMarket {
  wardCode: WardCode;
  points: QuarterPoint[];
  latestYoyPct: number | null;
  yoyStatus: YoyStatus;
}

/** Public aggregate only. Prices remain yen/m²; display conversion happens in UI. */
export interface MarketData extends SamplePolicy {
  referenceQuarter: Quarter;
  collectedAt: string;
  wards: WardMarket[];
}

export type MarketResult =
  // Present only for explicit development demo; callers must show the fixture notice.
  | { marketData: MarketData; error: null; isDemo?: true }
  | { marketData: null; error: null | "unavailable" };
