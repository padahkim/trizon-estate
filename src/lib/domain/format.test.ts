import { describe, expect, test } from "vitest";
import { formatCollectedDate, formatPrice, formatYoy, pointStatusReason } from "./format";

describe("formatPrice", () => {
  test("converts yen/m2 to 만 엔/m2 with reversible decimal precision", () => {
    expect(formatPrice(1_000_000)).toBe("100.0");
    expect(formatPrice(1_234_567, { decimals: 1 })).toBe("123.5");
    expect(formatPrice(1_234_567, { decimals: 2 })).toBe("123.46");
    expect(formatPrice(12_345_678, { decimals: 0 })).toBe("1,235");
  });

  test("never turns null or non-positive values into zero", () => {
    expect(formatPrice(null)).toBeNull();
    expect(formatPrice(0)).toBeNull();
    expect(formatPrice(-100)).toBeNull();
    expect(formatPrice(Number.NaN)).toBeNull();
  });
});

describe("formatYoy", () => {
  test("formats positive, negative, and real 0% with neutral sign", () => {
    expect(formatYoy(4.24, "ok")).toEqual({ label: "전년 동기 대비 +4.2%", isMissing: false });
    expect(formatYoy(-2.14, "ok")).toEqual({ label: "전년 동기 대비 -2.1%", isMissing: false });
    expect(formatYoy(0, "ok")).toEqual({ label: "전년 동기 대비 0%", isMissing: false });
    expect(formatYoy(-0.01, "ok")).toEqual({ label: "전년 동기 대비 0%", isMissing: false });
  });

  test("distinguishes missing current and missing prior without emitting 0%", () => {
    const missingPrior = formatYoy(null, "missing_prior");
    expect(missingPrior.isMissing).toBe(true);
    expect(missingPrior.label).toContain("전년 동기 자료가 없어");
    expect(missingPrior.label).not.toContain("0%");

    const missingCurrent = formatYoy(null, "missing_current");
    expect(missingCurrent.isMissing).toBe(true);
    expect(missingCurrent.label).toContain("비교할 수 없습니다");
    expect(missingCurrent.label).not.toContain("0%");
  });
});

describe("formatCollectedDate and pointStatusReason", () => {
  test("formats ISO collectedAt date without timezone drift", () => {
    expect(formatCollectedDate("2026-08-01T00:00:00+09:00")).toBe("2026-08-01");
    // Collected at 08:30 in Tokyo; the publisher stores UTC.
    expect(formatCollectedDate("2026-07-31T23:30:00.000Z")).toBe("2026-08-01");
    expect(formatCollectedDate("2026-08-01T14:59:59Z")).toBe("2026-08-01");
    expect(formatCollectedDate("not a date")).toBe("not a date");
  });

  test("returns distinct Korean reasons for insufficient_sample and no_data", () => {
    expect(pointStatusReason({ quarter: "2026-Q2", status: "insufficient_sample", sampleCount: 6, priceYenPerM2: null }))
      .toContain("표본 부족");
    expect(pointStatusReason({ quarter: "2026-Q2", status: "no_data", sampleCount: 0, priceYenPerM2: null }))
      .toContain("거래 자료 없음");
  });
});
