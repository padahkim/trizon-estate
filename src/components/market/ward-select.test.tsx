// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { WARDS } from "@/lib/domain/wards";
import { WardSelect } from "./ward-select";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  HTMLElement.prototype.scrollIntoView = vi.fn();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

test("displays 전체 지도 by default, opens searchable list of 23 wards, and selects a ward", async () => {
  const onSelect = vi.fn();
  await act(() => root.render(<WardSelect selectedWardCode={null} onSelect={onSelect} />));

  const trigger = container.querySelector<HTMLButtonElement>('[role="combobox"]');
  expect(trigger?.textContent).toContain("전체 지도");

  await act(() => trigger?.click());

  const options = document.body.querySelectorAll('[role="option"]');
  expect(options).toHaveLength(WARDS.length);
  expect(document.body.textContent).toContain("신주쿠구");
  expect(document.body.textContent).toContain("新宿区");

  const shinjuku = Array.from(options).find((el) => el.textContent?.includes("신주쿠구")) as HTMLElement | undefined;
  expect(shinjuku).toBeDefined();
  await act(() => shinjuku?.click());
  expect(onSelect).toHaveBeenCalledWith("13104");
});

test("shows selected ward name in Korean and Japanese", async () => {
  await act(() => root.render(<WardSelect selectedWardCode="13113" onSelect={vi.fn()} />));
  const trigger = container.querySelector<HTMLButtonElement>('[role="combobox"]');
  expect(trigger?.textContent).toContain("시부야구");
  expect(trigger?.textContent).toContain("渋谷区");
});
