import type { Quarter, QuarterPoint } from "@/types/market";
import { quarterStartDate } from "./quarters";

export type RangeYears = 1 | 3 | 5;

export interface ChartSegmentPoint {
  quarter: Quarter;
  time: string;
  value: number;
  point: QuarterPoint;
}

export interface ChartSegment {
  points: ChartSegmentPoint[];
  isSinglePoint: boolean;
}

const QUARTERS_PER_RANGE: Record<RangeYears, number> = {
  1: 4,
  3: 12,
  5: 20,
};

export function slicePointsByRange(points: readonly QuarterPoint[], rangeYears: RangeYears): QuarterPoint[] {
  const count = QUARTERS_PER_RANGE[rangeYears];
  return points.slice(-count);
}

/**
 * Splits points into maximal contiguous valid runs so missing quarters are never
 * interpolated with a line segment across gaps.
 */
export function buildContinuousSegments(points: readonly QuarterPoint[]): ChartSegment[] {
  const segments: ChartSegment[] = [];
  let current: ChartSegmentPoint[] = [];

  for (const point of points) {
    if (point.priceYenPerM2 !== null && Number.isFinite(point.priceYenPerM2) && point.priceYenPerM2 > 0) {
      current.push({
        quarter: point.quarter,
        time: quarterStartDate(point.quarter),
        value: point.priceYenPerM2 / 10_000,
        point,
      });
    } else if (current.length > 0) {
      segments.push({ points: current, isSinglePoint: current.length === 1 });
      current = [];
    }
  }

  if (current.length > 0) {
    segments.push({ points: current, isSinglePoint: current.length === 1 });
  }

  return segments;
}

export function formatTimeAsQuarter(time: unknown): string {
  if (typeof time === "string") {
    const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(time);
    if (match) {
      const month = Number(match[2]);
      const quarter = Math.floor((month - 1) / 3) + 1;
      if (quarter >= 1 && quarter <= 4) return `${match[1]}-Q${quarter}`;
    }
    return time;
  }
  if (typeof time === "object" && time !== null && "year" in time && "month" in time) {
    const { year, month } = time as { year: number; month: number };
    const quarter = Math.floor((month - 1) / 3) + 1;
    if (quarter >= 1 && quarter <= 4) return `${String(year).padStart(4, "0")}-Q${quarter}`;
  }
  return "";
}
