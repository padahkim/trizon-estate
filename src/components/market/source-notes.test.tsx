// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createSyntheticMarketData } from "@/lib/dev/market-fixture";
import { SourceNotes } from "./source-notes";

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

test("shows summary and mandatory attributions while collapsed, and reveals metadata thresholds when expanded", async () => {
  const data = createSyntheticMarketData();
  await act(() => root.render(<SourceNotes marketData={data} />));

  // Always visible even when accordion is collapsed
  expect(container.textContent).toContain("자료를 읽는 방법");
  expect(container.textContent).toContain("같은 집의 가격 상승률을 뜻하지 않습니다");
  expect(container.textContent).toContain("국가가 직접 작성한 통계가 아닙니다");
  expect(container.textContent).toContain("XIT001");
  expect(container.textContent).toContain("N03");
  expect(container.textContent).toContain("TradingView");
  expect(container.textContent).toContain(data.referenceQuarter);
  expect(container.textContent).toContain("2026-08-01");
  // No implementation terms leaked to user text
  expect(container.textContent).not.toMatch(/\b(RPC|GeoJSON|Supabase)\b/i);

  const trigger = container.querySelector<HTMLButtonElement>("button");
  expect(trigger?.textContent).toContain("자세히 보기");
  await act(() => trigger?.click());

  // Uses metadata sample thresholds (7 and 18 in synthetic data), not hardcoded 10/30
  expect(container.textContent).toContain(`${data.minSampleCount}건`);
  expect(container.textContent).toContain(`${data.lowSampleThreshold}건`);
  expect(container.textContent).toContain("5㎡");
});

test("does not invent dates or sample counts when marketData is null", async () => {
  await act(() => root.render(<SourceNotes marketData={null} />));
  expect(container.textContent).toContain("자료를 읽는 방법");
  expect(container.textContent).toContain("국가가 직접 작성한 통계가 아닙니다");
  expect(container.textContent).not.toMatch(/\d+([.,]\d+)?\s*(만 엔|%|건)/);
});

test("uses background focus ring offset on #data-notes", async () => {
  await act(() => root.render(<SourceNotes marketData={null} />));
  const section = container.querySelector<HTMLElement>("#data-notes");
  expect(section?.tabIndex).toBe(-1);
  expect(section?.className).toContain("focus-visible:ring-offset-2");
  expect(section?.className).toContain("focus-visible:ring-offset-background");
});

test("omits low-sample range text when minSampleCount equals lowSampleThreshold", async () => {
  const data = { ...createSyntheticMarketData(), minSampleCount: 10, lowSampleThreshold: 10 };
  await act(() => root.render(<SourceNotes marketData={data} />));
  const trigger = container.querySelector<HTMLButtonElement>("button");
  await act(() => trigger?.click());
  expect(container.textContent).toContain("10건 미만 표본 부족");
  expect(container.textContent).toContain("10건 이상 정상");
  expect(container.textContent).not.toContain("9건 이하");
  expect(container.textContent).not.toContain("표본 적음");
});
