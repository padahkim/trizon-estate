// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createSyntheticMarketData } from "@/lib/dev/market-fixture";
import { QuarterReader } from "./quarter-reader";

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

test("displays selected quarter details, low_sample badge, and missing reasons", async () => {
  const fixture = createSyntheticMarketData();
  const onChange = vi.fn();

  // wardIndex 10 has ok, insufficient_sample (index 5), no_data (index 6)
  const points = fixture.wards[10].points;
  await act(() => root.render(<QuarterReader points={points} selectedQuarter={points[5].quarter} onChange={onChange} />));
  expect(container.textContent).toContain(points[5].quarter);
  expect(container.textContent).toContain("표본 부족");
  expect(container.textContent).toContain(`집계 ${points[5].sampleCount}건`);
  expect(container.textContent).not.toContain("0 만 엔");

  await act(() => root.render(<QuarterReader points={points} selectedQuarter={points[6].quarter} onChange={onChange} />));
  expect(container.textContent).toContain("거래 자료 없음");
  expect(container.textContent).toContain("집계 0건");

  // wardIndex 1 latest is low_sample
  const lowPoints = fixture.wards[1].points;
  await act(() => root.render(<QuarterReader points={lowPoints} selectedQuarter={lowPoints[19].quarter} onChange={onChange} />));
  expect(container.textContent).toContain("표본 적음");
  expect(container.textContent).toContain("100.0 만 엔/㎡");
});

test("supports prev/next buttons and ArrowLeft/ArrowRight keyboard navigation", async () => {
  const points = createSyntheticMarketData().wards[0].points.slice(-4);
  const onChange = vi.fn();

  await act(() => root.render(<QuarterReader points={points} selectedQuarter={points[1].quarter} onChange={onChange} />));
  const buttons = container.querySelectorAll("button");
  const prevButton = Array.from(buttons).find((b) => b.textContent?.includes("이전 분기"));
  const nextButton = Array.from(buttons).find((b) => b.textContent?.includes("다음 분기"));
  expect(prevButton?.disabled).toBe(false);
  expect(nextButton?.disabled).toBe(false);

  await act(() => prevButton?.click());
  expect(onChange).toHaveBeenCalledWith(points[0].quarter);

  await act(() => nextButton?.click());
  expect(onChange).toHaveBeenCalledWith(points[2].quarter);

  const readerRegion = container.querySelector<HTMLElement>("[data-quarter-reader]");
  expect(readerRegion?.getAttribute("role")).toBe("group");
  expect(readerRegion?.tabIndex).toBe(0);
  await act(() => {
    readerRegion?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  });
  expect(onChange).toHaveBeenLastCalledWith(points[2].quarter);

  await act(() => {
    readerRegion?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  });
  expect(onChange).toHaveBeenLastCalledWith(points[0].quarter);
});

test("handles empty points and disables navigation at the first and last quarters", async () => {
  const onChange = vi.fn();
  await act(() => root.render(<QuarterReader points={[]} selectedQuarter={null} onChange={onChange} />));
  expect(container.firstChild).toBeNull();

  const points = createSyntheticMarketData().wards[0].points.slice(-3);
  const prevButton = () => Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("이전 분기"));
  const nextButton = () => Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("다음 분기"));
  const reader = () => container.querySelector<HTMLElement>("[data-quarter-reader]");

  // First quarter boundary
  await act(() => root.render(<QuarterReader points={points} selectedQuarter={points[0].quarter} onChange={onChange} />));
  expect(reader()?.getAttribute("role")).toBe("group");
  expect(prevButton()?.disabled).toBe(true);
  expect(nextButton()?.disabled).toBe(false);
  await act(() => {
    reader()?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  });
  expect(onChange).not.toHaveBeenCalled();
  await act(() => {
    reader()?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  });
  expect(onChange).toHaveBeenCalledExactlyOnceWith(points[1].quarter);

  // Last quarter boundary (null defaults to latest)
  onChange.mockClear();
  await act(() => root.render(<QuarterReader points={points} selectedQuarter={null} onChange={onChange} />));
  expect(prevButton()?.disabled).toBe(false);
  expect(nextButton()?.disabled).toBe(true);
  await act(() => {
    reader()?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  });
  expect(onChange).not.toHaveBeenCalled();
  await act(() => {
    reader()?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  });
  expect(onChange).toHaveBeenCalledExactlyOnceWith(points[1].quarter);
});
