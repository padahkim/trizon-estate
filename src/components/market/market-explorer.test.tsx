// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createSyntheticMarketData, SYNTHETIC_DATA_NOTICE } from "@/lib/dev/market-fixture";
import type { WardCode } from "@/types/market";
import { MarketExplorer } from "./market-explorer";

let lastResetToken = 0;

vi.mock("@/components/map/ward-map", () => ({
  WardMap: ({
    selectedWardCode,
    onSelect,
    resetToken,
    onlyWard,
    toolbar,
  }: {
    selectedWardCode: WardCode | null;
    onSelect: (code: WardCode) => void;
    resetToken: number;
    onlyWard?: WardCode | null;
    toolbar?: ReactNode;
  }) => {
    lastResetToken = resetToken;
    return (
      <div data-testid="mock-ward-map" data-selected={selectedWardCode ?? ""} data-reset={resetToken} data-only={onlyWard ?? ""}>
        {toolbar}
        <button type="button" data-testid="pick-shibuya" onClick={() => onSelect("13113")}>
          시부야구 선택
        </button>
        <button type="button" data-testid="pick-shinjuku" onClick={() => onSelect("13104")}>
          신주쿠구 선택
        </button>
      </div>
    );
  },
}));

vi.mock("@/components/chart/price-chart", () => ({
  LIGHTWEIGHT_CHARTS_NOTICE: "TradingView Lightweight Charts™ · Copyright (c) 2025 TradingView, Inc.",
  TRADINGVIEW_URL: "https://www.tradingview.com/",
  PriceChart: ({ rangeYears }: { rangeYears: number }) => (
    <div data-testid="mock-price-chart" data-range={rangeYears} />
  ),
}));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  lastResetToken = 0;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

test("starts unselected with 5y default, announces ward selection, preserves period on reset, and shows demo banner only when isDemo", async () => {
  const data = createSyntheticMarketData();
  await act(() => root.render(<MarketExplorer result={{ marketData: data, error: null, isDemo: true }} isDemo />));

  expect(container.textContent).toContain(SYNTHETIC_DATA_NOTICE);
  expect(container.textContent).toContain("구를 선택해 가격을 살펴보세요");

  const resetBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "전체 보기");
  expect(resetBtn?.disabled).toBe(true);

  // Select Shibuya from map
  const pickShibuya = container.querySelector<HTMLButtonElement>('[data-testid="pick-shibuya"]');
  await act(() => pickShibuya?.click());

  expect(container.textContent).toContain("시부야구");
  expect(resetBtn?.disabled).toBe(false);
  expect(container.querySelector('[aria-live="polite"]')?.textContent).toContain("시부야구");

  // Switch range to 1년
  const oneYearBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "1년");
  await act(() => oneYearBtn?.click());
  expect(container.querySelector('[data-testid="mock-price-chart"]')?.getAttribute("data-range")).toBe("1");

  // Reset to 전체 보기 increments resetToken and clears ward, but keeps 1년 range!
  await act(() => resetBtn?.click());
  expect(lastResetToken).toBe(1);
  expect(container.textContent).toContain("구를 선택해 가격을 살펴보세요");
  expect(resetBtn?.disabled).toBe(true);

  // Re-selecting another ward keeps 1년 range
  const pickShinjuku = container.querySelector<HTMLButtonElement>('[data-testid="pick-shinjuku"]');
  await act(() => pickShinjuku?.click());
  expect(container.querySelector('[data-testid="mock-price-chart"]')?.getAttribute("data-range")).toBe("1");
});

test("distinguishes server unavailable error and empty DB without demo notice or invented numbers", async () => {
  await act(() => root.render(<MarketExplorer result={{ marketData: null, error: "unavailable" }} isDemo={false} />));
  expect(container.textContent).toContain("가격 자료를 불러오지 못했습니다");
  expect(container.textContent).not.toContain(SYNTHETIC_DATA_NOTICE);
  expect(container.textContent).not.toMatch(/\d+([.,]\d+)?\s*(만 엔|%|건)/);

  await act(() => root.render(<MarketExplorer result={{ marketData: null, error: null }} isDemo={false} />));
  expect(container.textContent).toContain("아직 공개된 가격 자료가 없습니다");
  expect(container.textContent).not.toContain(SYNTHETIC_DATA_NOTICE);
  expect(container.textContent).not.toMatch(/\d+([.,]\d+)?\s*(만 엔|%|건)/);
});

vi.mock("@/components/rental/rental-panel", () => ({ default: () => <div data-testid="mock-rental-panel" /> }));

test("rentals appear only when enabled locally, and switching back restores the chosen ward", async () => {
  const data = createSyntheticMarketData();
  const button = (name: string) => Array.from(container.querySelectorAll("button")).find((b) => b.textContent === name);
  const map = () => container.querySelector('[data-testid="mock-ward-map"]');
  await act(() => root.render(<MarketExplorer key="off" result={{ marketData: null, error: null }} isDemo={false} />));
  expect(map()?.getAttribute("data-only")).toBe("");
  expect(button("임대")).toBeUndefined();

  await act(() => root.render(<MarketExplorer key="on" result={{ marketData: data, error: null }} isDemo={false} rentalEnabled />));
  expect(container.querySelector('[data-testid="mock-rental-panel"]')).toBeNull();
  for (const label of ["매매", "임대"]) {
    const toggleBtn = button(label);
    expect(toggleBtn?.className).toContain("focus-visible:ring-offset-2");
    expect(toggleBtn?.className).toContain("focus-visible:ring-offset-background");
  }
  await act(() => container.querySelector<HTMLButtonElement>('[data-testid="pick-shibuya"]')?.click());
  await act(() => button("1년")?.click());
  expect(container.querySelector('[data-testid="mock-price-chart"]')?.getAttribute("data-range")).toBe("1");
  await act(async () => button("임대")?.click());
  await vi.waitFor(() => expect(container.querySelector('[data-testid="mock-rental-panel"]')).not.toBeNull());
  expect([map()?.getAttribute("data-only"), map()?.getAttribute("data-selected")]).toEqual(["13104", "13104"]);
  expect(container.querySelector('[role="combobox"]')).toBeNull();
  expect(container.querySelector("#data-notes")).toBeNull();
  await act(async () => button("매매")?.click());
  expect(map()?.getAttribute("data-selected")).toBe("13113");
  expect(container.querySelector('[data-testid="mock-price-chart"]')?.getAttribute("data-range")).toBe("1");

  await act(async () => root.render(<MarketExplorer key="alone" result={{ marketData: null, error: "unavailable" }} isDemo={false} rentalEnabled />));
  expect(map()?.getAttribute("data-only")).toBe("13104");
});
