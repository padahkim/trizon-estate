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

  test("formats repeating decimals cleanly at 1 decimal place without exposing 16-digit tails", () => {
    const scale = buildPriceScale([60_000_000 / 55, 100_000_000 / 45]);
    expect(scale.kind).toBe("range");
    expect(scale.bins).toHaveLength(5);
    expect(scale.bins[0].lowerLabel).toBe("109.1");
    expect(scale.bins[4].upperLabel).toBe("222.2");
    for (const bin of scale.bins) {
      expect(bin.lowerLabel).toMatch(/^\d+(?:,\d{3})*(?:\.\d)?$/);
      expect(bin.upperLabel).toMatch(/^\d+(?:,\d{3})*(?:\.\d)?$/);
      expect(bin.upperLabel).not.toBe(bin.lowerLabel);
    }

    const equal = buildPriceScale([60_000_000 / 55]);
    expect(equal.kind).toBe("equal");
    expect(equal.bins[0].lowerLabel).toBe("109.1");
    expect(equal.bins[0].upperLabel).toBe("109.1");
  });

  test("escalates decimal precision minimally only when adjacent boundaries collide", () => {
    const closeRepeating = buildPriceScale([60_000_000 / 55, 60_000_000 / 55 + 500]);
    expect(closeRepeating.bins).toHaveLength(5);
    expect(closeRepeating.bins[0].lowerLabel).toBe("109.09");
    expect(closeRepeating.bins[4].upperLabel).toBe("109.14");
    for (const bin of closeRepeating.bins) {
      expect(bin.lowerLabel).toMatch(/^\d+(?:,\d{3})*(?:\.\d{1,2})?$/);
      expect(bin.upperLabel).toMatch(/^\d+(?:,\d{3})*(?:\.\d{1,2})?$/);
      expect(bin.upperLabel).not.toBe(bin.lowerLabel);
    }

    const closeExact = buildPriceScale([1_000_000, 1_000_050]);
    expect(closeExact.bins).toHaveLength(5);
    expect(closeExact.bins[0].lowerLabel).toBe("100");
    expect(closeExact.bins[4].upperLabel).toBe("100.005");
    for (const bin of closeExact.bins) {
      expect(bin.upperLabel).not.toBe(bin.lowerLabel);
    }

    const subUnit = buildPriceScale([100, 100_000]);
    expect(subUnit.bins[0].lowerLabel).toBe("0.01");
    expect(subUnit.bins[0].lowerLabel).not.toBe("0");
  });
});
