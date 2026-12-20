import { describe, expect, test } from "vitest";
import { buildPriceScale, PRICE_COLORS, UNAVAILABLE_COLOR } from "./price-scale";

describe("reversible latest-quarter equal-interval design scale (yen/m²)", () => {
  test("has five ordered bins, half-open internal bounds and an inclusive maximum", () => {
    const values = [1_000_000, 500_000, null, 750_000];
    const scale = buildPriceScale(values);
    expect(values).toEqual([1_000_000, 500_000, null, 750_000]);
    expect(scale.kind).toBe("range");
    expect(scale.bins.map((bin) => bin.lower)).toEqual([500_000, 600_000, 700_000, 800_000, 900_000]);
    expect(scale.bins.map((bin) => bin.upper)).toEqual([600_000, 700_000, 800_000, 900_000, 1_000_000]);
    expect(scale.bins.map((bin) => bin.upperInclusive)).toEqual([false, false, false, false, true]);
    expect(scale.bins.map((bin) => bin.color)).toEqual(PRICE_COLORS);
    for (let i = 0; i < 5; i++) {
      expect(scale.colorFor(scale.bins[i].lower)).toBe(PRICE_COLORS[i]);
      expect(scale.colorFor(scale.bins[i].upper - 0.01)).toBe(PRICE_COLORS[i]);
    }
    expect(scale.colorFor(1_000_000)).toBe(PRICE_COLORS[4]);
    expect(scale.bins[0].lowerLabel).toBe("50");
    expect(scale.bins[4].upperLabel).toBe("100");
  });

  test("retains the middle price color for equal values, including one valid ward", () => {
    const scale = buildPriceScale([null, 800_000, 800_000]);
    expect(scale.kind).toBe("equal");
    expect(scale.bins).toHaveLength(1);
    expect(scale.bins[0]).toMatchObject({ lower: 800_000, upper: 800_000, upperInclusive: true, color: PRICE_COLORS[2] });
    expect(scale.colorFor(800_000)).toBe(PRICE_COLORS[2]);
  });

  test("never manufactures a price or range from missing/invalid data", () => {
    const scale = buildPriceScale([null, NaN, Infinity, -Infinity, 0, -10]);
    expect(scale.kind).toBe("empty");
    expect(scale.bins).toEqual([]);
    for (const value of [null, 0, NaN, Infinity, -1, 500_000]) expect(scale.colorFor(value)).toBe(UNAVAILABLE_COLOR);
  });

  test("invalid or out-of-domain values remain unavailable", () => {
    const scale = buildPriceScale([500_000, 1_000_000]);
    for (const value of [null, 0, NaN, Infinity, -1, 499_999, 1_000_001]) expect(scale.colorFor(value)).toBe(UNAVAILABLE_COLOR);
  });

  test.each([
    [999_999.99, 1_000_000.01],
    [1, 1.0000000001],
    [1e100, 2e100],
    [Number.MAX_VALUE / 2, Number.MAX_VALUE],
    [Number.MIN_VALUE, Number.MIN_VALUE * 10],
    [1, 1 + Number.EPSILON],
  ])("keeps narrow/extreme bounds distinguishable: %s to %s", (min, max) => {
    const scale = buildPriceScale([min, max]);
    expect(scale.kind).toBe("range");
    expect(scale.bins.length).toBeGreaterThan(0);
    for (const bin of scale.bins) {
      expect(Number.isFinite(bin.lower) && Number.isFinite(bin.upper)).toBe(true);
      expect(bin.upper).toBeGreaterThan(bin.lower);
      expect(bin.upperLabel).not.toBe(bin.lowerLabel);
      expect(bin.lowerLabel).not.toBe("0");
    }
    expect(scale.colorFor(min)).not.toBe(UNAVAILABLE_COLOR);
    expect(scale.colorFor(max)).not.toBe(UNAVAILABLE_COLOR);
  });
});
