import { describe, expect, test } from "vitest";
import type { Quarter } from "../../types/market";
import { quartersEndingAt, quarterStartDate } from "./quarters";

describe("quarter arithmetic", () => {
  test("includes the reference in exactly 20 ascending quarters, across six calendar years", () => {
    const quarters = quartersEndingAt("2026-Q1");
    expect(quarters).toHaveLength(20);
    expect(quarters[0]).toBe("2021-Q2");
    expect(quarters.at(-1)).toBe("2026-Q1");
    expect(new Set(quarters).size).toBe(20);
    expect(quarters).toEqual([...quarters].sort());
  });

  test("supports explicit counts and year rollover without local time arithmetic", () => {
    expect(quartersEndingAt("2024-Q1", 3)).toEqual(["2023-Q3", "2023-Q4", "2024-Q1"]);
    expect(quartersEndingAt("2024-Q4", 1)).toEqual(["2024-Q4"]);
    expect(quartersEndingAt("0001-Q2", 2)).toEqual(["0001-Q1", "0001-Q2"]);
  });

  test.each([
    ["2024-Q1", "2024-01-01"], ["2024-Q2", "2024-04-01"],
    ["2024-Q3", "2024-07-01"], ["2024-Q4", "2024-10-01"],
    ["0099-Q2", "0099-04-01"],
  ] as const)("maps %s to the quarter start %s", (quarter, date) => {
    expect(quarterStartDate(quarter)).toBe(date);
  });

  test.each(["2024-Q0", "2024-Q5", "24-Q1", "2024-Q01", "2024-q1", "2024-Q1\n", "0000-Q1", " 2024-Q1"])(
    "rejects malformed quarter %j at runtime", (value) => {
      expect(() => quartersEndingAt(value as Quarter)).toThrow();
      expect(() => quarterStartDate(value as Quarter)).toThrow();
    },
  );

  test.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER])("rejects impossible count %s", (count) => {
    expect(() => quartersEndingAt("2024-Q1", count)).toThrow();
  });

  test("rejects a range extending before the four digit calendar", () => {
    expect(() => quartersEndingAt("0001-Q1", 2)).toThrow();
  });
});
