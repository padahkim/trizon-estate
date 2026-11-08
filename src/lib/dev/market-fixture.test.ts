import { expect, test } from "vitest";
import { parseMarketData } from "../domain/market-schema";
import { createSyntheticMarketData, SYNTHETIC_DATA_NOTICE } from "./market-fixture";

test("synthetic data is reproducible, independent per call, and passes the public contract", () => {
  const first = createSyntheticMarketData();
  const second = createSyntheticMarketData();
  expect(first).toEqual(second);
  expect(parseMarketData(first)).toEqual(first);
  expect(first.wards).toHaveLength(23);
  expect(first.wards.every((ward) => ward.points.length === 20)).toBe(true);
  first.wards[0].points[0].sampleCount = 999;
  expect(second.wards[0].points[0].sampleCount).not.toBe(999);
  expect(SYNTHETIC_DATA_NOTICE).toBe("개발용 예시 자료 · 실제 거래 통계가 아닙니다");
});

test("covers sample states, real zero semantics, and missing prior with current data", () => {
  const data = createSyntheticMarketData();
  expect(new Set(data.wards.map((ward) => ward.points[19].status))).toEqual(
    new Set(["ok", "low_sample", "insufficient_sample", "no_data"]),
  );
  expect(data.wards.some((ward) => ward.yoyStatus === "ok" && ward.latestYoyPct === 0)).toBe(true);
  expect(data.wards.some((ward) => ward.points[19].priceYenPerM2 !== null && ward.yoyStatus === "missing_prior" && ward.latestYoyPct === null)).toBe(true);
  expect(data.wards.some((ward) => ward.yoyStatus === "ok" && ward.latestYoyPct! > 0)).toBe(true);
  expect(data.wards.some((ward) => ward.yoyStatus === "ok" && ward.latestYoyPct! < 0)).toBe(true);
});

test("covers one-point, empty 1/3/5-year ranges, historical data despite latest missing, and equal latest prices", () => {
  const data = createSyntheticMarketData();
  expect(data.wards.some((ward) => ward.points.filter((p) => p.priceYenPerM2 !== null).length === 1)).toBe(true);
  for (const count of [4, 12, 20]) {
    expect(data.wards.some((ward) => ward.points.slice(-count).every((p) => p.priceYenPerM2 === null))).toBe(true);
  }
  expect(data.wards.some((ward) => ward.points[19].priceYenPerM2 === null && ward.points.some((p) => p.priceYenPerM2 !== null))).toBe(true);
  const latestPrices = data.wards.map((ward) => ward.points[19].priceYenPerM2).filter((price) => price !== null);
  expect(latestPrices.length).toBeGreaterThan(1);
  expect(new Set(latestPrices).size).toBe(1);
});
