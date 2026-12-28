// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createSyntheticMarketData } from "@/lib/dev/market-fixture";
import { PriceChart } from "./price-chart";

const mock = vi.hoisted(() => ({
  charts: [] as FakeChart[],
  markerCalls: [] as { series: FakeSeries; markers: unknown[] }[],
  observers: [] as FakeObserver[],
  fail: false,
}));

class FakeSeries {
  data: unknown[] = [];
  setData = vi.fn((data: unknown[]) => {
    this.data = data;
  });
  constructor(public options: Record<string, unknown>) {}
}

class FakeChart {
  series: FakeSeries[] = [];
  crosshairHandlers = new Set<(param: { time?: unknown }) => void>();
  removed = false;
  applyOptions = vi.fn();
  fitContent = vi.fn();
  timeScale = vi.fn(() => ({ fitContent: this.fitContent }));
  addSeries = vi.fn((_def: unknown, options: Record<string, unknown> = {}) => {
    const s = new FakeSeries(options);
    this.series.push(s);
    return s;
  });
  removeSeries = vi.fn((s: FakeSeries) => {
    this.series = this.series.filter((item) => item !== s);
  });
  subscribeCrosshairMove = vi.fn((handler: (param: { time?: unknown }) => void) => {
    this.crosshairHandlers.add(handler);
  });
  unsubscribeCrosshairMove = vi.fn((handler: (param: { time?: unknown }) => void) => {
    this.crosshairHandlers.delete(handler);
  });
  remove = vi.fn(() => {
    this.removed = true;
  });
  constructor(public container: HTMLElement, public options: Record<string, unknown>) {
    if (mock.fail) throw new Error("canvas unavailable");
    mock.charts.push(this);
  }
}

class FakeObserver {
  observe = vi.fn();
  disconnect = vi.fn();
  constructor(public callback: () => void) {
    mock.observers.push(this);
  }
}

vi.mock("lightweight-charts", () => ({
  ColorType: { Solid: "solid" },
  LineSeries: "LineSeries",
  createChart: (container: HTMLElement, options: Record<string, unknown>) => new FakeChart(container, options),
  createSeriesMarkers: (series: FakeSeries, markers: unknown[]) => {
    mock.markerCalls.push({ series, markers });
    return { setMarkers: vi.fn(), detach: vi.fn() };
  },
}));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  mock.charts.length = 0;
  mock.markerCalls.length = 0;
  mock.observers.length = 0;
  mock.fail = false;
  // jsdom has no canvas implementation.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
  vi.stubGlobal("ResizeObserver", FakeObserver);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("mounts one chart instance, splits continuous segments across gaps, and preserves attribution", async () => {
  const fixture = createSyntheticMarketData();
  // wardIndex 10 has 2 continuous segments separated by gaps
  await act(() => root.render(<PriceChart points={fixture.wards[10].points} rangeYears={5} />));

  expect(mock.charts).toHaveLength(1);
  const chart = mock.charts[0];
  expect((chart.options.layout as { attributionLogo?: boolean }).attributionLogo).toBe(true);
  // 1 whitespace timeline series + 2 continuous data segments
  expect(chart.series).toHaveLength(3);
  expect(chart.series[0].data).toHaveLength(20);
  expect(chart.series[1].data).toHaveLength(5);
  expect(chart.series[2].data).toHaveLength(13);

  // Changing rangeYears reuses the same chart instance without recreating it
  await act(() => root.render(<PriceChart points={fixture.wards[10].points} rangeYears={1} />));
  expect(mock.charts).toHaveLength(1);
  expect(chart.series[0].data).toHaveLength(4);

  // Attribution notice and TradingView link are visible
  expect(container.textContent).toContain("TradingView");
  expect(container.querySelector('a[href="https://www.tradingview.com/"]')).not.toBeNull();

  // Unmount cleans up chart, listeners, and observer
  await act(() => root.unmount());
  root = createRoot(container);
  expect(chart.remove).toHaveBeenCalledTimes(1);
  expect(chart.unsubscribeCrosshairMove).toHaveBeenCalledTimes(1);
  expect(mock.observers[0].disconnect).toHaveBeenCalledTimes(1);
});

test("renders single-point marker and empty-range notice cleanly", async () => {
  const fixture = createSyntheticMarketData();
  // wardIndex 5 has a single valid point in 5 years
  await act(() => root.render(<PriceChart points={fixture.wards[5].points} rangeYears={5} />));
  expect(mock.markerCalls).toHaveLength(1);
  expect(mock.markerCalls[0].markers).toHaveLength(1);

  // wardIndex 7 has no valid points at all
  await act(() => root.render(<PriceChart points={fixture.wards[7].points} rangeYears={5} />));
  expect(container.textContent).toContain("이 기간에 표시할 가격 자료가 없습니다");
});

test("contains chart creation failure inside the chart area", async () => {
  mock.fail = true;
  const fixture = createSyntheticMarketData();
  await act(() => root.render(<PriceChart points={fixture.wards[0].points} rangeYears={5} />));
  expect(container.textContent).toContain("차트를 표시하지 못했습니다");
  expect(container.textContent).not.toContain("canvas unavailable");
});

test("contains a later drawing failure, cleans up immediately, and keeps the rest of the page mounted", async () => {
  const fixture = createSyntheticMarketData();
  const page = (points: (typeof fixture.wards)[0]["points"]) => <><p>구 요약</p><PriceChart points={points} rangeYears={5} /></>;
  await act(() => root.render(page(fixture.wards[0].points)));
  const chart = mock.charts[0];
  const observer = mock.observers[0];
  chart.addSeries.mockImplementation(() => { throw new Error("private drawing detail"); });
  await act(() => root.render(page(fixture.wards[10].points)));
  expect(chart.remove).toHaveBeenCalledTimes(1);
  expect(chart.unsubscribeCrosshairMove).toHaveBeenCalledTimes(1);
  expect(observer.disconnect).toHaveBeenCalledTimes(1);
  expect(container.textContent).toContain("구 요약");
  expect(container.textContent).toContain("차트를 표시하지 못했습니다");
  expect(container.textContent).not.toContain("private drawing detail");

  await act(() => root.unmount());
  root = createRoot(container);
  expect(chart.remove).toHaveBeenCalledTimes(1);
});

test("uses background focus ring offset on heading and syncs selected quarter on range round-trip and ward switch", async () => {
  const fixture = createSyntheticMarketData();
  const prev = () => Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("이전 분기"))!;
  const reader = () => container.querySelector("[data-quarter-reader]")!;

  await act(() => root.render(<PriceChart points={fixture.wards[0].points} rangeYears={5} />));
  const heading = container.querySelector("h3");
  expect(heading?.className).toContain("focus-visible:ring-offset-2");
  expect(heading?.className).toContain("focus-visible:ring-offset-background");
  expect(reader().textContent).toContain("2026-Q2");

  // Move back 5 quarters to 2025-Q1 (outside 1-year range).
  for (let i = 0; i < 5; i++) {
    await act(() => prev().click());
  }
  expect(reader().textContent).toContain("2025-Q1");

  // Shrinking to 1년 clamps to 2026-Q2, and expanding back to 5년 stays on 2026-Q2.
  await act(() => root.render(<PriceChart points={fixture.wards[0].points} rangeYears={1} />));
  expect(reader().textContent).toContain("2026-Q2");
  await act(() => root.render(<PriceChart points={fixture.wards[0].points} rangeYears={5} />));
  expect(reader().textContent).toContain("2026-Q2");

  // A quarter still inside 1년 is preserved when changing range.
  await act(() => prev().click());
  expect(reader().textContent).toContain("2026-Q1");
  await act(() => root.render(<PriceChart points={fixture.wards[0].points} rangeYears={1} />));
  expect(reader().textContent).toContain("2026-Q1");

  // Switching to another ward resets to the latest quarter.
  await act(() => root.render(<PriceChart points={fixture.wards[10].points} rangeYears={1} />));
  expect(reader().textContent).toContain("2026-Q2");
});

test("reports an unavailable canvas before the library can fail in a later frame", async () => {
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
  await act(() => root.render(<PriceChart points={createSyntheticMarketData().wards[0].points} rangeYears={5} />));
  expect(mock.charts).toHaveLength(0);
  expect(container.textContent).toContain("차트를 표시하지 못했습니다");
});
