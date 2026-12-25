// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { EMPTY_FILTERS, type RentalFilters } from "@/lib/rental/contract";
import { RentalFilterForm } from "./rental-filters";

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

const inputByLabel = (label: string) => container.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const button = (name: string) => [...container.querySelectorAll("button")].find((item) => item.textContent === name)!;
const type = (label: string, value: string) =>
  act(() => {
    const input = inputByLabel(label);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

test("updates search text and parses valid numeric filters including scaled totals and details fields", async () => {
  let latest: RentalFilters = EMPTY_FILTERS;
  const onChange = vi.fn((next: RentalFilters) => {
    latest = next;
  });
  const render = (filters: RentalFilters) => act(() => root.render(<RentalFilterForm filters={filters} onChange={onChange} />));

  await render(latest);
  await type("역, 건물, 주소 검색", "東新宿");
  expect(latest.text).toBe("東新宿");

  await render(latest);
  await type("월 합계 최소, 만 엔", "12.5");
  expect(latest.minTotal).toBe(125_000);

  await render(latest);
  await type("월 합계 최대, 만 엔", "18");
  expect(latest.maxTotal).toBe(180_000);

  await render(latest);
  await type("면적 최소, 제곱미터", "35");
  expect(latest.minArea).toBe(35);

  await render(latest);
  await type("면적 최대, 제곱미터", "55.5");
  expect(latest.maxArea).toBe(55.5);

  await render(latest);
  await type("역까지 도보 최대, 분", "10");
  expect(latest.maxWalk).toBe(10);

  await render(latest);
  await type("건축 연수 최대, 년", "20");
  expect(latest.maxAge).toBe(20);

  await render(latest);
  await type("층 최소", "2");
  expect(latest.minFloor).toBe(2);

  await render(latest);
  await type("월 합계 최소, 만 엔", "");
  expect(latest.minTotal).toBeNull();
});

test("marks invalid numeric input without emitting change, restores on blur, and clears on resetKey", async () => {
  const onChange = vi.fn();
  await act(() => root.render(<RentalFilterForm filters={EMPTY_FILTERS} onChange={onChange} resetKey={0} />));

  await type("월 합계 최소, 만 엔", "abc");
  const minTotalInput = inputByLabel("월 합계 최소, 만 엔");
  expect(onChange).not.toHaveBeenCalled();
  expect(minTotalInput.getAttribute("aria-invalid")).toBe("true");
  expect(minTotalInput.className).toContain("border-destructive");

  // Incrementing resetKey clears invalid draft even when value stays null.
  await act(() => root.render(<RentalFilterForm filters={EMPTY_FILTERS} onChange={onChange} resetKey={1} />));
  expect(minTotalInput.value).toBe("");
  expect(minTotalInput.getAttribute("aria-invalid")).toBeNull();
  expect(minTotalInput.className).not.toContain("border-destructive");

  // Blur restores the previous valid value when invalid text is entered.
  const withMax = { ...EMPTY_FILTERS, maxTotal: 155_000 };
  await act(() => root.render(<RentalFilterForm filters={withMax} onChange={onChange} resetKey={1} />));
  const maxTotalInput = inputByLabel("월 합계 최대, 만 엔");
  expect(maxTotalInput.value).toBe("15.5");
  await type("월 합계 최대, 만 엔", "15.x");
  expect(onChange).not.toHaveBeenCalled();
  expect(maxTotalInput.getAttribute("aria-invalid")).toBe("true");
  expect(maxTotalInput.className).toContain("border-destructive");

  await act(() => {
    maxTotalInput.focus();
    maxTotalInput.blur();
  });
  expect(maxTotalInput.value).toBe("15.5");
  expect(maxTotalInput.getAttribute("aria-invalid")).toBeNull();
  expect(maxTotalInput.className).not.toContain("border-destructive");
});

test("toggles layout, kind, and initial-cost chips in canonical order and updates detail counter", async () => {
  let latest: RentalFilters = EMPTY_FILTERS;
  const onChange = vi.fn((next: RentalFilters) => {
    latest = next;
  });
  const render = (filters: RentalFilters) => act(() => root.render(<RentalFilterForm filters={filters} onChange={onChange} />));

  await render(latest);
  await act(() => button("1LDK").click());
  await render(latest);
  await act(() => button("1K").click());
  expect(latest.layouts).toEqual(["1K", "1LDK"]);

  await render(latest);
  expect(button("1K").getAttribute("aria-pressed")).toBe("true");
  expect(button("1LDK").getAttribute("aria-pressed")).toBe("true");

  const summary = container.querySelector("summary")!;
  expect(summary.textContent).toBe("조건 더 보기");

  await act(() => button("맨션").click());
  await render(latest);
  await act(() => button("시키킹 없음").click());
  await render(latest);
  await act(() => button("레이킹 없음").click());
  await render(latest);
  expect(latest.kinds).toEqual(["mansion"]);
  expect(latest.noDeposit).toBe(true);
  expect(latest.noKeyMoney).toBe(true);
  expect(summary.textContent).toContain("· 3개 적용");
});

test("applies focus ring offset classes to inputs, chips, and summary", async () => {
  await act(() => root.render(<RentalFilterForm filters={EMPTY_FILTERS} onChange={vi.fn()} />));

  const controls: Element[] = [
    ...container.querySelectorAll("input"),
    ...container.querySelectorAll("button"),
    container.querySelector("summary")!,
  ];
  expect(controls.length).toBeGreaterThan(0);
  for (const control of controls) {
    expect(control.className).toContain("focus-visible:ring-2");
    expect(control.className).toContain("focus-visible:ring-offset-2");
    expect(control.className).toContain("focus-visible:ring-offset-background");
  }
});
