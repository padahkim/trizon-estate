import { describe, expect, expectTypeOf, test, vi } from "vitest";
import type { HousingRule, Quarter } from "../../types/market";
import type { NormalizationResult } from "../../types/ingest";
import { normalizeTransactions } from "./normalize";

const quarter = "2026-Q1";
// Synthetic criteria only; a production housing definition remains undecided.
const housingRule: HousingRule = { allowedUses: ["住宅"] };

function row(patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    PriceCategory: "不動産取引価格情報", Type: "中古マンション等",
    MunicipalityCode: "13101", Period: "2026年第1四半期",
    Use: "住宅", Purpose: "事務所", TradePrice: "60000000", Area: "60",
    DistrictName: "SYNTHETIC_PRIVATE_ADDRESS", ...patch,
  };
}

test("normalization requires an explicit rule and returns a private ingestion contract", () => {
  expectTypeOf(normalizeTransactions).parameters.toEqualTypeOf<[unknown[], Quarter, HousingRule]>();
  expectTypeOf(normalizeTransactions).returns.toEqualTypeOf<NormalizationResult>();
});

test("keeps identical independent transactions and their original one-based row ordinals", () => {
  const rows = [row(), row({ Type: "宅地(土地)" }), row()];
  const before = structuredClone(rows);
  const result = normalizeTransactions(rows, quarter, housingRule);
  expect(result.transactions).toEqual([1, 3].map((rowOrdinal) => ({
    rowOrdinal, quarter, wardCode: "13101", tradePriceYen: 60_000_000,
    areaM2: 60, priceYenPerM2: 1_000_000,
  })));
  expect(result.excluded.wrong_type).toBe(1);
  expect(Object.values(result.excluded).reduce((a, b) => a + b, 0)).toBe(1);
  expect(rows).toEqual(before);
  expect(JSON.stringify(result)).not.toContain("SYNTHETIC_PRIVATE_ADDRESS");
});

test("uses exact caller-supplied Use values without substituting Purpose or substring matches", () => {
  const rows = [row(), row({ Use: "住宅", Purpose: "" }), row({ Use: "住宅、店舗" }),
    row({ Use: "事務所", Purpose: "住宅" }), row({ Use: "", Purpose: "住宅" }),
    row({ Use: null, Purpose: "住宅" }), row({ Use: undefined, Purpose: "住宅" }),
    row({ Use: " 住宅" }), row({ Use: "住宅 " })];
  const result = normalizeTransactions(rows, quarter, housingRule);
  expect(result.transactions.map((t) => t.rowOrdinal)).toEqual([1, 2]);
  expect(result.excluded.disallowed_use).toBe(7);
  const custom = normalizeTransactions(rows, quarter, { allowedUses: ["住宅、店舗"] });
  expect(custom.transactions.map((t) => t.rowOrdinal)).toEqual([3]);
  expect(normalizeTransactions(rows, quarter, { allowedUses: [] }).transactions).toEqual([]);
});

describe("source identity and partition checks", () => {
  test.each([
    [{ PriceCategory: "成約価格情報" }, "wrong_category"],
    [{ PriceCategory: "01" }, "wrong_category"],
    [{ PriceCategory: undefined }, "wrong_category"],
    [{ Type: "宅地(土地と建物)" }, "wrong_type"],
    [{ Type: "中古マンション" }, "wrong_type"],
    [{ MunicipalityCode: "13201" }, "invalid_ward"],
    [{ MunicipalityCode: "13124" }, "invalid_ward"],
    [{ MunicipalityCode: 13101 }, "invalid_ward"],
    [{ Period: "2025年第1四半期" }, "wrong_period"],
    [{ Period: "2026年第2四半期" }, "wrong_period"],
    [{ Period: "2026-Q1" }, "wrong_period"],
    [{ Period: "2026年第1四半期\n" }, "wrong_period"],
  ] as const)("excludes %j as %s", (patch, reason) => {
    const result = normalizeTransactions([row(patch)], quarter, housingRule);
    expect(result.transactions).toEqual([]);
    expect(result.excluded[reason]).toBe(1);
    expect(Object.values(result.excluded).reduce((a, b) => a + b, 0)).toBe(1);
  });

  test("counts malformed rows and gives each excluded row only its first failed check", () => {
    const result = normalizeTransactions([
      null, undefined, [], "row", 1,
      row({ PriceCategory: "成約価格情報", Type: "other", TradePrice: "invalid" }),
      row({ MunicipalityCode: "13123" }),
    ], quarter, housingRule);
    expect(result.excluded.invalid_row).toBe(5);
    expect(result.excluded.wrong_category).toBe(1);
    expect(result.excluded.wrong_type).toBe(0);
    expect(result.transactions[0]).toMatchObject({ rowOrdinal: 7, wardCode: "13123" });
    expect(normalizeTransactions(new Array(2), quarter, housingRule).excluded.invalid_row).toBe(2);
  });
});

describe("whole positive decimal strings only", () => {
  const invalidNumbers: unknown[] = [
    "", " ", " 60", "60 ", "60\n", "60\r", "60\t", "\u00a060", "６０", "6e1", "6E1",
    "+60", "-60", "0", "0.0", ".5", "60.", "60,000", "1_000", "60㎡", "60以上", "60以下",
    "2000㎡以上", "60abc", "NaN", "Infinity", "0x10", 60, null, undefined,
    "9".repeat(400), `0.${"0".repeat(400)}1`,
  ];
  test.each(invalidNumbers)("rejects invalid price %j", (value) => {
    const result = normalizeTransactions([row({ TradePrice: value })], quarter, housingRule);
    expect(result.transactions).toEqual([]);
    expect(result.excluded.invalid_trade_price).toBe(1);
  });
  test.each(invalidNumbers)("rejects invalid area %j", (value) => {
    const result = normalizeTransactions([row({ Area: value })], quarter, housingRule);
    expect(result.transactions).toEqual([]);
    expect(result.excluded.invalid_area).toBe(1);
  });

  test("accepts positive decimal strings without rounding or trusting upstream unit prices", () => {
    const result = normalizeTransactions([row({ TradePrice: "100.25", Area: "03.5", UnitPrice: "999" })], quarter, housingRule);
    expect(result.transactions[0]).toMatchObject({ tradePriceYen: 100.25, areaM2: 3.5, priceYenPerM2: 100.25 / 3.5 });
  });

  test("excludes division overflow and underflow even when both operands are finite and positive", () => {
    const huge = `1${"0".repeat(308)}`;
    const tiny = `0.${"0".repeat(307)}1`;
    const result = normalizeTransactions([
      row({ TradePrice: huge, Area: tiny }), row({ TradePrice: tiny, Area: huge }),
    ], quarter, housingRule);
    expect(result.transactions).toEqual([]);
    expect(result.excluded.invalid_unit_price).toBe(2);
  });
});

test("empty input returns empty transactions and explicit zero exclusion counters", () => {
  expect(normalizeTransactions([], quarter, housingRule)).toEqual({ transactions: [], excluded: {
    invalid_row: 0, wrong_category: 0, wrong_type: 0, invalid_ward: 0, wrong_period: 0,
    disallowed_use: 0, invalid_trade_price: 0, invalid_area: 0, invalid_unit_price: 0,
  } });
});

test("invalid request or housing criteria fail without echoing rows or logging raw data", () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    for (const rule of [undefined, null, {}, { allowedUses: "住宅" }, { allowedUses: [null] }, { allowedUses: [""] }, { allowedUses: [" "] }]) {
      expect(() => normalizeTransactions([row()], quarter, rule as HousingRule)).toThrow(TypeError);
    }
    expect(() => normalizeTransactions([row()], "2026-Q5" as Quarter, housingRule)).toThrow(TypeError);
    expect(() => normalizeTransactions(null as unknown as unknown[], quarter, housingRule)).toThrow(TypeError);
    normalizeTransactions([row(), row({ TradePrice: "SYNTHETIC_PRIVATE_PRICE" })], quarter, housingRule);
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); }
});
