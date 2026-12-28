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

test("allows long ward names to wrap without truncation at 320px", async () => {
  await act(() => root.render(<WardSelect selectedWardCode="13123" onSelect={vi.fn()} />));
  const trigger = container.querySelector<HTMLButtonElement>('[role="combobox"]');
  const label = trigger?.querySelector("span");
  expect(trigger?.className).toContain("min-w-[min(240px,100%)]");
  expect(label?.className).not.toContain("truncate");
  expect(trigger?.textContent).toContain("에도가와구");
  expect(trigger?.textContent).toContain("江戸川区");
});

test("command input shows focus-within ring with popover offset and handles disabled, aria-expanded, and same-ward reselection", async () => {
  const onSelect = vi.fn();
  await act(() => root.render(<WardSelect selectedWardCode="13104" onSelect={onSelect} />));
  const trigger = container.querySelector<HTMLButtonElement>('[role="combobox"]');
  expect(trigger?.getAttribute("aria-expanded")).toBe("false");
  expect(trigger?.getAttribute("aria-controls")).toBe("ward-select-popover");

  await act(() => trigger?.click());
  expect(trigger?.getAttribute("aria-expanded")).toBe("true");
  const wrapper = document.body.querySelector("[cmdk-input-wrapper]");
  expect(wrapper?.className).toContain("focus-within:ring-2");
  expect(wrapper?.className).toContain("focus-within:ring-ring");
  expect(wrapper?.className).toContain("focus-within:ring-offset-2");
  expect(wrapper?.className).toContain("focus-within:ring-offset-popover");

  const options = document.body.querySelectorAll('[role="option"]');
  const shinjuku = Array.from(options).find((el) => el.textContent?.includes("신주쿠구")) as HTMLElement | undefined;
  await act(() => shinjuku?.click());
  expect(onSelect).not.toHaveBeenCalled();

  await act(() => root.render(<WardSelect selectedWardCode="13104" onSelect={onSelect} disabled />));
  expect(container.querySelector<HTMLButtonElement>('[role="combobox"]')?.disabled).toBe(true);
});
