// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createSyntheticMarketData } from "@/lib/dev/market-fixture";
import { WardPanel } from "./ward-panel";

vi.mock("@/components/chart/price-chart", () => ({
  PriceChart: ({
    rangeYears,
    headingId,
    headingRef,
  }: {
    rangeYears: number;
    headingId?: string;
    headingRef?: React.RefObject<HTMLHeadingElement | null>;
  }) => (
    <div data-testid="mock-price-chart" data-range={rangeYears}>
      <h3 id={headingId} ref={headingRef} tabIndex={-1}>
        분기별 가격 추이
      </h3>
    </div>
  ),
}));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

test("shows empty selection prompt when no ward is selected", async () => {
  const data = createSyntheticMarketData();
  await act(() => root.render(<WardPanel marketData={data} ward={null} rangeYears={5} onRangeChange={vi.fn()} />));
  expect(container.textContent).toContain("구를 선택해 가격을 살펴보세요");
});

test("renders ok, low_sample, insufficient_sample, no_data, missing_prior, and real 0% accurately", async () => {
  const data = createSyntheticMarketData();
  const onRangeChange = vi.fn();

  // wardIndex 0: ok, real 0% YoY
  await act(() => root.render(<WardPanel marketData={data} ward={data.wards[0]} rangeYears={5} onRangeChange={onRangeChange} />));
  expect(container.textContent).toContain("지요다구");
  expect(container.textContent).toContain("千代田区");
  expect(container.textContent).toContain("100.0");
  expect(container.textContent).toContain("만 엔/㎡");
  expect(container.textContent).toContain("전년 동기 대비 0%");
  expect(container.textContent).toContain(`기준 ${data.referenceQuarter}`);

  // wardIndex 1: low_sample
  await act(() => root.render(<WardPanel marketData={data} ward={data.wards[1]} rangeYears={5} onRangeChange={onRangeChange} />));
  expect(container.textContent).toContain("표본 적음");
  expect(container.textContent).toContain("100.0");

  // wardIndex 2: insufficient_sample
  await act(() => root.render(<WardPanel marketData={data} ward={data.wards[2]} rangeYears={5} onRangeChange={onRangeChange} />));
  expect(container.textContent).toContain("표본 부족");
  expect(container.textContent).toContain("가격을 표시할 만큼 집계 건수가 충분하지 않습니다");
  expect(container.textContent).not.toContain("0 만 엔/㎡");

  // wardIndex 3: no_data
  await act(() => root.render(<WardPanel marketData={data} ward={data.wards[3]} rangeYears={5} onRangeChange={onRangeChange} />));
  expect(container.textContent).toContain("거래 자료 없음");
  expect(container.textContent).toContain("집계 0건");

  // wardIndex 4: ok current, missing_prior YoY
  await act(() => root.render(<WardPanel marketData={data} ward={data.wards[4]} rangeYears={5} onRangeChange={onRangeChange} />));
  expect(container.textContent).toContain("100.0");
  expect(container.textContent).toContain("전년 동기 자료가 없어 비교할 수 없습니다");
});

test("handles period switching and mobile jump-to-chart focus", async () => {
  const data = createSyntheticMarketData();
  const onRangeChange = vi.fn();
  const scrollIntoView = vi.fn();
  HTMLElement.prototype.scrollIntoView = scrollIntoView;

  await act(() => root.render(<WardPanel marketData={data} ward={data.wards[0]} rangeYears={5} onRangeChange={onRangeChange} />));
  const buttons = Array.from(container.querySelectorAll("button"));
  const oneYearBtn = buttons.find((b) => b.textContent === "1년");
  const fiveYearBtn = buttons.find((b) => b.textContent === "5년");
  expect(fiveYearBtn?.getAttribute("aria-pressed")).toBe("true");
  expect(oneYearBtn?.getAttribute("aria-pressed")).toBe("false");

  await act(() => oneYearBtn?.click());
  expect(onRangeChange).toHaveBeenCalledWith(1);

  const jumpBtn = buttons.find((b) => b.textContent?.includes("차트 보기"));
  await act(() => jumpBtn?.click());
  expect(scrollIntoView).toHaveBeenCalledTimes(1);
  expect(document.activeElement?.id).toBe("ward-chart-title");
});
