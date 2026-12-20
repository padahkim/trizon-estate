import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { buildPriceScale, PRICE_COLORS } from "@/lib/domain/price-scale";
import { MapLegend } from "./map-legend";

test("legend conveys unit, all five numeric intervals, inclusion rules and missing color", () => {
  const html = renderToStaticMarkup(<MapLegend scale={buildPriceScale([500_000, 1_000_000])} />);
  expect(html).toContain("가격 범례");
  for (const text of ["낮음", "높음", "만 엔/㎡", "50 이상 · 60 미만", "90 이상 · 100 이하", "회색: 표본 부족 또는 거래 자료 없음"]) expect(html).toContain(text);
  for (const color of PRICE_COLORS) expect(html).toContain(color);
});

test("equal-price legend uses one swatch with the actual price", () => {
  const html = renderToStaticMarkup(<MapLegend scale={buildPriceScale([800_000, 800_000])} />);
  expect(html).toContain("동일 가격 · 80 만 엔/㎡");
  expect(html).not.toContain("미만");
});

test("missing prices have a reason and no invented numeric legend", () => {
  const html = renderToStaticMarkup(<MapLegend scale={buildPriceScale([null])} />);
  expect(html).toContain("표시할 가격 자료가 없습니다");
  expect(html).not.toContain("이상");
  expect(html).not.toContain("0 만 엔");
});
