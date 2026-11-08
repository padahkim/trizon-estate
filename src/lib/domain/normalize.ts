import type { HousingRule, Quarter } from "../../types/market";
import type { ExclusionReason, NormalizationResult } from "../../types/ingest";
import { isQuarter } from "./quarters.ts";
import { isWardCode } from "./wards.ts";

function positiveDecimal(value: unknown): number | null {
  if (typeof value !== "string" || value.trim() !== value || !/^[0-9]+(?:\.[0-9]+)?$/.test(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** Pure XIT001 Japanese-response normalization; no IO, logging, or policy defaults. */
export function normalizeTransactions(rows: unknown[], quarter: Quarter, housingRule: HousingRule): NormalizationResult {
  if (!Array.isArray(rows) || !isQuarter(quarter)) throw new TypeError("Invalid normalization input");
  if (!housingRule || !Array.isArray(housingRule.allowedUses)
    || Array.from(housingRule.allowedUses).some((use) => typeof use !== "string" || use.trim().length === 0)) {
    throw new TypeError("Invalid housing rule");
  }
  const allowedUses = new Set(housingRule.allowedUses);
  // https://www.reinfolib.mlit.go.jp/help/apiManual/xit001 (language=ja)
  const expectedPeriod = `${quarter.slice(0, 4)}年第${quarter.at(-1)}四半期`;
  const result: NormalizationResult = { transactions: [], excluded: {
    invalid_row: 0, wrong_category: 0, wrong_type: 0, invalid_ward: 0, wrong_period: 0,
    disallowed_use: 0, invalid_trade_price: 0, invalid_area: 0, invalid_unit_price: 0,
  } };
  const exclude = (reason: ExclusionReason) => { result.excluded[reason]++; };

  for (const [index, input] of rows.entries()) {
    if (input === null || typeof input !== "object" || Array.isArray(input)) { exclude("invalid_row"); continue; }
    const row = input as Record<string, unknown>;
    if (row.PriceCategory !== "不動産取引価格情報") { exclude("wrong_category"); continue; }
    if (row.Type !== "中古マンション等") { exclude("wrong_type"); continue; }
    if (!isWardCode(row.MunicipalityCode)) { exclude("invalid_ward"); continue; }
    if (row.Period !== expectedPeriod) { exclude("wrong_period"); continue; }
    // Purpose describes future use and is deliberately never consulted.
    if (typeof row.Use !== "string" || !allowedUses.has(row.Use)) { exclude("disallowed_use"); continue; }
    const tradePriceYen = positiveDecimal(row.TradePrice);
    if (tradePriceYen === null) { exclude("invalid_trade_price"); continue; }
    const areaM2 = positiveDecimal(row.Area);
    if (areaM2 === null) { exclude("invalid_area"); continue; }
    const priceYenPerM2 = tradePriceYen / areaM2;
    if (!Number.isFinite(priceYenPerM2) || priceYenPerM2 <= 0) { exclude("invalid_unit_price"); continue; }
    // Ordinals preserve independent equal-price/equal-area rows without exposing originals.
    result.transactions.push({ rowOrdinal: index + 1, quarter, wardCode: row.MunicipalityCode, tradePriceYen, areaM2, priceYenPerM2 });
  }
  return result;
}
