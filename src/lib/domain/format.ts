import type { QuarterPoint, YoyStatus } from "@/types/market";

/**
 * Reversible UI display precision option (default: 1 decimal place in 만 엔/㎡).
 * Final product precision will be confirmed after reviewing real MLIT sample data.
 */
export const DEFAULT_PRICE_DECIMALS = 1;

export interface FormatPriceOptions {
  decimals?: number;
}

export function formatPrice(yenPerM2: number | null, options?: FormatPriceOptions): string | null {
  if (yenPerM2 === null || !Number.isFinite(yenPerM2) || yenPerM2 <= 0) return null;
  const decimals = options?.decimals ?? DEFAULT_PRICE_DECIMALS;
  const manYen = yenPerM2 / 10_000;
  return new Intl.NumberFormat("ko-KR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(manYen);
}

export interface FormattedYoy {
  label: string;
  isMissing: boolean;
}

export function formatYoy(yoyPct: number | null, yoyStatus: YoyStatus): FormattedYoy {
  if (yoyStatus === "missing_current") {
    return { label: "기준 분기 가격 자료가 없어 비교할 수 없습니다", isMissing: true };
  }
  if (yoyStatus === "missing_prior" || yoyPct === null || !Number.isFinite(yoyPct)) {
    return { label: "전년 동기 자료가 없어 비교할 수 없습니다", isMissing: true };
  }
  const rounded = Math.round(yoyPct * 10) / 10;
  if (Object.is(rounded, -0) || rounded === 0) {
    return { label: "전년 동기 대비 0%", isMissing: false };
  }
  const sign = rounded > 0 ? "+" : "-";
  return { label: `전년 동기 대비 ${sign}${Math.abs(rounded).toFixed(1)}%`, isMissing: false };
}

export function formatCollectedDate(collectedAt: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(collectedAt);
  return match ? match[1] : collectedAt;
}

export function pointStatusReason(point: QuarterPoint): string {
  switch (point.status) {
    case "insufficient_sample":
      return "표본 부족 · 가격을 표시할 만큼 집계 건수가 충분하지 않습니다";
    case "no_data":
      return "거래 자료 없음 · 이 분기에 집계된 거래 자료가 없습니다";
    case "low_sample":
      return "표본 적음";
    case "ok":
      return "";
  }
}
