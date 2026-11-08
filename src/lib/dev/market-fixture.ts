import type { MarketData, QuarterPoint, SamplePolicy, WardMarket } from "../../types/market";
import { quartersEndingAt } from "../domain/quarters";
import { WARDS } from "../domain/wards";

export const SYNTHETIC_DATA_NOTICE = "개발용 예시 자료 · 실제 거래 통계가 아닙니다";

/**
 * 합성 자료 전용: all prices, counts, policy and timestamps below are invented.
 * Import only in tests or explicit dev:demo; never a server empty/error fallback.
 * No clock, random state, API, database, or production policy defaults are used.
 */
export function createSyntheticMarketData(): MarketData {
  const referenceQuarter = "2026-Q2";
  const quarters = quartersEndingAt(referenceQuarter);
  // Synthetic parameters deliberately differ from the unconfirmed PRD proposals.
  const policy: SamplePolicy = { minSampleCount: 7, lowSampleThreshold: 18 };
  const wards: WardMarket[] = WARDS.map(({ code }, wardIndex) => {
    const points: QuarterPoint[] = quarters.map((quarter, pointIndex) => {
      const point: QuarterPoint = {
        quarter, status: "ok", sampleCount: policy.lowSampleThreshold + (wardIndex + pointIndex) % 12,
        priceYenPerM2: pointIndex === 19 || wardIndex === 0 ? 1_000_000 : 600_000 + wardIndex * 23_000 + pointIndex * 8_000,
      };
      // Equal valid latest prices exercise the map's identical-price legend.
      if (wardIndex === 1 && pointIndex === 19) return { ...point, status: "low_sample", sampleCount: policy.minSampleCount };
      if ((wardIndex === 2 && pointIndex === 19) || (wardIndex === 10 && pointIndex === 5)) {
        return { ...point, status: "insufficient_sample", sampleCount: policy.minSampleCount - 1, priceYenPerM2: null };
      }
      if ((wardIndex === 3 && pointIndex === 19) // Latest missing, history retained.
        || (wardIndex === 4 && pointIndex === 15) // Only prior-year comparison missing.
        || (wardIndex === 5 && pointIndex !== 17) // One valid point in five years.
        || (wardIndex === 6 && pointIndex >= 8) // Empty one/three-year ranges.
        || wardIndex === 7 // Empty full five-year range.
        || (wardIndex === 10 && pointIndex === 6)) { // Interior gap for chart segments.
        return { ...point, status: "no_data", sampleCount: 0, priceYenPerM2: null };
      }
      if (pointIndex === 15 && wardIndex === 8) point.priceYenPerM2 = 1_250_000;
      if (pointIndex === 15 && wardIndex === 9) point.priceYenPerM2 = 800_000;
      return point;
    });
    const current = points[19].priceYenPerM2;
    const prior = points[15].priceYenPerM2;
    return {
      wardCode: code, points,
      latestYoyPct: current === null || prior === null ? null : (current - prior) / prior * 100,
      yoyStatus: current === null ? "missing_current" : prior === null ? "missing_prior" : "ok",
    };
  });
  return { referenceQuarter, collectedAt: "2026-08-01T00:00:00+09:00", ...policy, wards };
}
