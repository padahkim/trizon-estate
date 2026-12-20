import { describe, expect, test } from "vitest";
import { createSyntheticMarketData } from "@/lib/dev/market-fixture";
import { buildContinuousSegments, formatTimeAsQuarter, slicePointsByRange } from "./chart-segments";

describe("slicePointsByRange", () => {
  const fixture = createSyntheticMarketData();
  const points = fixture.wards[0].points;

  test("slices 4, 12, and 20 quarters anchored at the reference quarter end", () => {
    const oneYear = slicePointsByRange(points, 1);
    const threeYears = slicePointsByRange(points, 3);
    const fiveYears = slicePointsByRange(points, 5);

    expect(oneYear).toHaveLength(4);
    expect(threeYears).toHaveLength(12);
    expect(fiveYears).toHaveLength(20);
    expect(oneYear.at(-1)?.quarter).toBe(fixture.referenceQuarter);
    expect(threeYears.at(-1)?.quarter).toBe(fixture.referenceQuarter);
    expect(fiveYears.at(-1)?.quarter).toBe(fixture.referenceQuarter);
    expect(oneYear[0].quarter).toBe("2025-Q3");
  });
});

describe("buildContinuousSegments", () => {
  const fixture = createSyntheticMarketData();

  test("splits across interior insufficient_sample and no_data gaps without interpolating", () => {
    // wardIndex 10 has gaps at indices 5 (insufficient_sample) and 6 (no_data)
    const segments = buildContinuousSegments(fixture.wards[10].points);
    expect(segments).toHaveLength(2);
    expect(segments[0].points).toHaveLength(5);
    expect(segments[0].isSinglePoint).toBe(false);
    expect(segments[1].points).toHaveLength(13);
    expect(segments[1].isSinglePoint).toBe(false);
    expect(segments[0].points[0].time).toBe("2021-07-01");
    expect(segments[0].points[0].value).toBeCloseTo(fixture.wards[10].points[0].priceYenPerM2! / 10_000);
  });

  test("marks a lone valid quarter as a single-point segment", () => {
    // wardIndex 5 has only index 17 valid
    const segments = buildContinuousSegments(fixture.wards[5].points);
    expect(segments).toHaveLength(1);
    expect(segments[0].isSinglePoint).toBe(true);
    expect(segments[0].points).toHaveLength(1);
    expect(segments[0].points[0].quarter).toBe(fixture.wards[5].points[17].quarter);
  });

  test("returns no segments when every quarter in range is missing", () => {
    // wardIndex 7 has no valid points at all
    expect(buildContinuousSegments(fixture.wards[7].points)).toEqual([]);
  });
});

describe("formatTimeAsQuarter", () => {
  test("formats YYYY-MM-DD strings and BusinessDay objects as YYYY-QN", () => {
    expect(formatTimeAsQuarter("2026-01-01")).toBe("2026-Q1");
    expect(formatTimeAsQuarter("2026-04-01")).toBe("2026-Q2");
    expect(formatTimeAsQuarter("2026-07-01")).toBe("2026-Q3");
    expect(formatTimeAsQuarter("2026-10-01")).toBe("2026-Q4");
    expect(formatTimeAsQuarter({ year: 2025, month: 10, day: 1 })).toBe("2025-Q4");
  });
});
