// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { RentalItem, RentalPage } from "@/lib/rental/contract";
import RentalPanel from "./rental-panel";

const item: RentalItem = { id: "jnc_900000000001", building: "합성맨션", address: "合成町", access: "合成線/合成駅 歩5分 · 合成線/別駅 歩9分", floor: "3階", layout: "1LDK",
  areaM2: 40, ageYears: 10, total: 142000, rent: 132000, fee: 10000, deposit: 0, keyMoney: 132000, url: "https://example.invalid/", firstDay: "2026-12-20",
  cut: { kind: "confirmed", before: 150000, day: "2026-12-22", percent: 5.33 }, initialCut: false, initialCutDetail: null };
const ready: RentalPage = { state: "ready", collectedAt: "2026-12-22T03:00:00Z", completeRuns: 2, problem: null, matched: 60, matchedCuts: 1, medianPerM2: 3550, page: 1, pages: 2, items: [item] };

let root: Root, container: HTMLDivElement, reply: unknown, urls: string[];
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) });
  reply = ready; urls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    urls.push(url);
    return Response.json(url.includes("history") ? [{ from: "2026-12-20", to: "2026-12-21", total: 150000 }, { from: "2026-12-22", to: "2026-12-22", total: 142000 }] : reply);
  }));
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(300); });
const render = async () => { await act(() => root.render(<RentalPanel />)); await settle(); };
const button = (name: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === name)!;
const type = (label: string, value: string) => act(async () => {
  const input = container.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const lastQuery = () => Object.fromEntries(new URL(urls.at(-1)!, "http://x").searchParams);

test("typed conditions become one query, go back to page 1 and are remembered", async () => {
  await render();
  await act(async () => button("다음").click());
  await settle();
  expect(lastQuery()).toEqual({ page: "2" });
  await type("월 합계 최대, 만 엔", "15.5");
  await type("면적 최소, 제곱미터", "25");
  await act(async () => button("1K").click());
  await act(async () => button("내린 매물만").click());
  const before = urls.length;
  await settle();
  expect(urls.length).toBe(before + 1);
  expect(lastQuery()).toEqual({ maxTotal: "155000", minArea: "25", layouts: "1K", dropsOnly: "1", page: "1" });
  await type("월 합계 최대, 만 엔", "15.x");
  await settle();
  expect(lastQuery().maxTotal).toBe("155000");
  await act(() => root.unmount());
  root = createRoot(container);
  await render();
  expect(container.querySelector<HTMLInputElement>('[aria-label="월 합계 최대, 만 엔"]')!.value).toBe("15.5");
  await act(async () => button("초기화").click());
  await settle();
  expect(lastQuery()).toEqual({ page: "1" });
  await act(async () => button("내 조건 넣기").click());
  await settle();
  expect(lastQuery()).toMatchObject({ maxTotal: "180000", minArea: "35", maxWalk: "10", kinds: "mansion", layouts: "1K,1DK,1LDK" });
});

test("shows the cut, and loads price history only when opened", async () => {
  await render();
  for (const text of ["60건", "14.2만 엔", "−8,000엔 · 5.3%", "이전 15만 엔", "확정 인하", "㎡당 중앙값 3,550엔"]) expect(container.textContent).toContain(text);
  expect(urls.some((url) => url.includes("history"))).toBe(false);
  await act(async () => button("자세히").click());
  await settle();
  for (const text of ["12월 20일~12월 21일 · 15만 엔", "12월 22일 · 14.2만 엔", "시키킹 없음"]) expect(container.textContent).toContain(text);
});

test("tells no data, first day, refusal and failure apart", async () => {
  reply = { state: "empty", problem: { status: "halted", reason: "HTTP_403", day: "2026-12-23" } };
  await render();
  expect(container.textContent).toContain("첫 수집이 막혔습니다");
  expect(container.textContent).toContain("npm run rental:resume");
  expect(container.textContent).not.toContain("npm run rental:collect");
  reply = { state: "empty", problem: { status: "incomplete", reason: "NETWORK", day: "2026-12-23" } };
  await type("역, 건물, 주소 검색", "x");
  await settle();
  expect(container.textContent).toContain("첫 수집을 끝내지 못했습니다");
  reply = { state: "empty", problem: null };
  await type("역, 건물, 주소 검색", "xy");
  await settle();
  expect(container.textContent).toContain("npm run rental:collect");
  reply = { ...ready, completeRuns: 1, matched: 0, matchedCuts: 0, medianPerM2: null, pages: 1, items: [], problem: { status: "halted", reason: "HTTP_403", day: "2026-12-23" } };
  await type("역, 건물, 주소 검색", "a");
  await settle();
  expect(container.textContent).toContain("조건에 맞는 매물이 없습니다");
  expect(container.textContent).toContain("12월 23일에 SUUMO가 요청을 거부해");
  await act(async () => button("내린 매물만").click());
  await settle();
  expect(container.textContent).toContain("아직 비교할 수 없습니다");
  vi.mocked(fetch).mockRejectedValueOnce(new Error("private"));
  await type("역, 건물, 주소 검색", "b");
  await settle();
  expect(container.textContent).toContain("매물을 불러오지 못했습니다");
});

test("always renders #data-notes with SUUMO notice across all states and places last collected time above filters", async () => {
  const assertNotes = () => {
    const notes = container.querySelector<HTMLElement>("#data-notes");
    expect(notes).not.toBeNull();
    expect(notes?.tabIndex).toBe(-1);
    expect(notes?.textContent).toContain("SUUMO 광고를 개인용으로 관측한 값");
    expect(notes?.className).toContain("focus-visible:ring-offset-2");
    expect(notes?.className).toContain("focus-visible:ring-offset-background");
  };

  // Loading state (before debounce settles)
  await act(() => root.render(<RentalPanel />));
  expect(container.textContent).toContain("매물을 불러오는 중");
  assertNotes();

  // Ready state: last collected appears before filter form
  await settle();
  assertNotes();
  const lastCollected = [...container.querySelectorAll("p")].find((p) => p.textContent?.includes("마지막 정상 수집"));
  const form = container.querySelector('form[aria-label="매물 조건"]');
  expect(lastCollected).toBeDefined();
  expect(form).not.toBeNull();
  expect(Boolean(lastCollected!.compareDocumentPosition(form!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);

  // Focus ring offset on controls
  for (const el of [button("전체"), button("내린 매물만"), button("자세히"), container.querySelector("select")!, container.querySelector('a[href="https://example.invalid/"]')!]) {
    expect(el.className).toContain("focus-visible:ring-offset-2");
    expect(el.className).toContain("focus-visible:ring-offset-background");
  }

  // Empty state
  reply = { state: "empty", problem: null };
  await type("역, 건물, 주소 검색", "e");
  await settle();
  assertNotes();

  // Outdated state
  reply = { state: "outdated" };
  await type("역, 건물, 주소 검색", "o");
  await settle();
  expect(container.textContent).toContain("자료 형식을 갱신해야 합니다");
  assertNotes();

  // Unavailable state + retry
  vi.mocked(fetch).mockRejectedValueOnce(new Error("private"));
  await type("역, 건물, 주소 검색", "u");
  await settle();
  expect(container.textContent).toContain("매물을 불러오지 못했습니다");
  assertNotes();

  reply = ready;
  const beforeRetry = urls.length;
  await act(async () => button("다시 시도").click());
  await settle();
  expect(urls.length).toBe(beforeRetry + 1);
  expect(container.textContent).toContain("60건");
  assertNotes();
});

test("clears invalid null-based numeric input when 초기화 is clicked", async () => {
  await render();
  await type("월 합계 최소, 만 엔", "abc");
  const minInput = container.querySelector<HTMLInputElement>('[aria-label="월 합계 최소, 만 엔"]')!;
  expect(minInput.getAttribute("aria-invalid")).toBe("true");
  expect(minInput.className).toContain("border-destructive");

  await act(async () => button("초기화").click());
  await settle();
  expect(minInput.value).toBe("");
  expect(minInput.getAttribute("aria-invalid")).toBeNull();
  expect(minInput.className).not.toContain("border-destructive");
});

test("renders duplicate history start dates without duplicate React key warnings", async () => {
  vi.mocked(fetch).mockImplementation(async (input) => {
    const url = String(input);
    urls.push(url);
    return Response.json(
      url.includes("history")
        ? [
            { from: "2026-12-20", to: "2026-12-20", total: 150000 },
            { from: "2026-12-20", to: "2026-12-21", total: 145000 },
          ]
        : ready,
    );
  });
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await render();
    await act(async () => button("자세히").click());
    await settle();
    expect(container.textContent).toContain("12월 20일 · 15만 엔");
    expect(container.textContent).toContain("12월 20일~12월 21일 · 14.5만 엔");
    expect(errorSpy.mock.calls.some((args) => args.join(" ").includes("same key"))).toBe(false);
  } finally {
    errorSpy.mockRestore();
  }
});
