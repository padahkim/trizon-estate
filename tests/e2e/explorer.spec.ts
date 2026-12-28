import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createSyntheticMarketData } from "../../src/lib/dev/market-fixture";
import { startRpcServer, SYNTHETIC_ANON_KEY } from "../fixtures/rpc-server";

// Reuses the production build made by Playwright's webServer, with a second
// loopback server whose only data source is the synthetic RPC fixture.
let rpc: Awaited<ReturnType<typeof startRpcServer>>;
let server: ChildProcess;
let base: string;

test.beforeAll(async () => {
  rpc = await startRpcServer();
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  if (!address || typeof address === "string") throw new Error("No test port");
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  base = `http://127.0.0.1:${address.port}`;
  server = spawn(process.execPath, ["scripts/run-next.ts", "start", "--hostname", "127.0.0.1", "--port", String(address.port)], {
    // TRIZON_DEMO must be ignored in production.
    env: { PATH: process.env.PATH, NODE_ENV: "production", TRIZON_DEMO: "1", SUPABASE_URL: rpc.url, SUPABASE_ANON_KEY: SYNTHETIC_ANON_KEY },
    stdio: "ignore",
  });
  await expect.poll(() => fetch(`${base}/geo/tokyo-wards.geojson`).then((r) => r.status, () => 0), { timeout: 15_000 }).toBe(200);
});

test.afterAll(async () => {
  if (server && server.exitCode === null) {
    const exited = once(server, "exit");
    server.kill("SIGTERM");
    const force = setTimeout(() => server.kill("SIGKILL"), 5000);
    try { await exited; } finally { clearTimeout(force); }
  }
  await rpc?.close();
});

test.beforeEach(() => {
  rpc.setResponse({ body: createSyntheticMarketData() });
  rpc.requests.length = 0;
});

const select = (page: Page) => page.getByRole("combobox", { name: "구 선택" });
const panel = (page: Page) => page.getByRole("region", { name: "선택 구 상세 정보" });
const reader = (page: Page) => page.locator("[data-quarter-reader]");
const reset = (page: Page) => page.getByRole("button", { name: "전체 보기", exact: true });
const period = (page: Page, years: number) => page.getByRole("button", { name: `${years}년`, exact: true });

async function open(page: Page) {
  await page.goto(base);
  await expect(page.locator(".ward-map")).toHaveAttribute("data-map-ready", "true");
}

async function choose(page: Page, name: string) {
  await select(page).click();
  await page.getByPlaceholder("구 이름 검색").fill(name);
  await page.keyboard.press("Enter");
  await expect(select(page)).toContainText(name);
}

/** Horizontal runs of data-line pixels; a gap in the data must be a gap in the pixels. */
async function lineRuns(page: Page, chart: Locator) {
  await page.mouse.move(0, 0);
  // The attribution logo legitimately covers part of the line; exclude it from measurement only.
  await page.addStyleTag({ content: "#tv-attr-logo { visibility: hidden; }" });
  const image = (await chart.screenshot()).toString("base64");
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const runs: number[] = [];
    let current = 0;
    for (let x = 0; x < bitmap.width; x++) {
      let hit = false;
      for (let y = 0; y < bitmap.height && !hit; y++) {
        const i = (y * bitmap.width + x) * 4;
        hit = Math.abs(data[i] - 216) + Math.abs(data[i + 1] - 185) + Math.abs(data[i + 2] - 255) < 60;
      }
      if (hit) current++;
      else if (current) { runs.push(current); current = 0; }
    }
    if (current) runs.push(current);
    return runs;
  }, image);
}

function visibleLabels(page: Page) {
  return page.locator(".ward-map-label").evaluateAll((nodes) => {
    const boxes = nodes.filter((node) => getComputedStyle(node).visibility === "visible")
      .map((node) => ({ name: node.firstElementChild!.textContent, box: node.getBoundingClientRect() }));
    return {
      names: boxes.map((item) => item.name),
      overlaps: boxes.flatMap((a, i) => boxes.slice(i + 1)
        .filter((b) => a.box.left < b.box.right && b.box.left < a.box.right && a.box.top < b.box.bottom && b.box.top < a.box.bottom)
        .map((b) => `${a.name}/${b.name}`)),
    };
  });
}

test("explorer: keyboard flow keeps one snapshot, one map and one chart instance, and no external requests", async ({ page }) => {
  const requests: string[] = [];
  const problems: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
  await open(page);
  await expect(page.locator(".ward-map-label")).toHaveCount(23);
  await expect(reset(page)).toBeDisabled();
  await page.locator("canvas.maplibregl-canvas").evaluate((node) => { node.dataset.identity = "original"; });
  const legend = await page.getByRole("group", { name: "가격 범례" }).innerText();
  const settled = requests.length;

  await select(page).focus();
  await page.keyboard.press("Enter");
  const listbox = page.getByRole("listbox");
  await expect(listbox.getByRole("option")).toHaveCount(23);
  const controlled = await select(page).getAttribute("aria-controls");
  await expect(page.locator(`[id="${controlled}"]`).getByRole("listbox")).toBeVisible();
  await page.keyboard.type("없는구");
  await expect(page.getByText("일치하는 구가 없습니다")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(listbox).toHaveCount(0);
  await expect(select(page)).toBeFocused();
  await expect(select(page)).toContainText("전체 지도");

  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(select(page)).toContainText("주오구");
  await expect(page.locator('[aria-live="polite"][aria-atomic="true"]')).toHaveText("주오구 선택됨");
  await page.locator(".tv-lightweight-charts").evaluate((node) => { node.dataset.identity = "original"; });

  await choose(page, "시부야구");
  for (const [years, oldest] of [[1, "2025-Q3"], [3, "2023-Q3"], [5, "2021-Q3"]] as const) {
    await period(page, years).click();
    await expect(period(page, years)).toHaveAttribute("aria-pressed", "true");
    await expect(panel(page)).toContainText("기준 2026-Q2");
    await reader(page).focus();
    for (let i = 1; i < years * 4; i++) await page.keyboard.press("ArrowLeft");
    await expect(reader(page)).toContainText(oldest);
    await expect(page.getByRole("button", { name: "이전 분기" })).toBeDisabled();
  }
  await period(page, 3).click();
  await choose(page, "네리마구");
  await expect(period(page, 3)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".tv-lightweight-charts")).toHaveAttribute("data-identity", "original");
  await expect(page.locator("canvas.maplibregl-canvas")).toHaveAttribute("data-identity", "original");
  expect(await page.getByRole("group", { name: "가격 범례" }).innerText()).toBe(legend);

  await reset(page).click();
  await expect(page.getByRole("heading", { name: "구를 선택해 가격을 살펴보세요" })).toBeVisible();
  await expect(reset(page)).toBeDisabled();
  await choose(page, "시부야구");
  await expect(period(page, 3)).toHaveAttribute("aria-pressed", "true");

  expect(rpc.requests).toHaveLength(1);
  expect(requests.slice(settled)).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(base) && !url.startsWith("blob:") && !url.startsWith("data:"))).toEqual([]);
  expect(problems).toEqual([]);

  await page.reload();
  await expect(select(page)).toContainText("전체 지도");
  await choose(page, "시부야구");
  await expect(period(page, 5)).toHaveAttribute("aria-pressed", "true");
  expect(rpc.requests).toHaveLength(2);
});

test("explorer: map clicks select, and the same ward or empty space keeps the selection", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page);
  const label = (await page.locator('.ward-map-label[data-ward-code="13112"]').boundingBox())!;
  const center = [label.x + label.width / 2, label.y + label.height / 2] as const;
  await page.mouse.click(...center);
  await expect(select(page)).toContainText("세타가야구");
  await page.mouse.click(...center);
  await expect(select(page)).toContainText("세타가야구");
  const canvas = (await page.locator("canvas.maplibregl-canvas").boundingBox())!;
  await page.mouse.click(canvas.x + 4, canvas.y + 4);
  await expect(select(page)).toContainText("세타가야구");
  await page.screenshot({ path: ".runtime/explorer-desktop.png", fullPage: true });
});

test("explorer: desktop overview shows all 23 ward labels without covering each other", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const viewport = (await page.locator(".ward-map-viewport").boundingBox())!;
  expect(viewport.height).toBeCloseTo(576, 0); // docs/UI.md: clamp(480px, 64vh, 680px)
  const labels = await visibleLabels(page);
  expect(labels.names).toHaveLength(23);
  expect(labels.overlaps).toEqual([]);
});

test("explorer: every data state is distinct and missing quarters break the drawn line", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page);
  const chart = page.locator(".tv-lightweight-charts");
  const cases: [string, string[], string[]][] = [
    ["지요다구", ["100.0", "전년 동기 대비 0%"], ["비교할 수 없습니다"]],
    ["주오구", ["100.0", "표본 적음", "집계 7건"], ["표본 부족"]],
    ["미나토구", ["표본 부족", "기준 분기 가격 자료가 없어"], ["0.0", "0%"]],
    ["신주쿠구", ["거래 자료 없음", "집계 0건"], ["0.0", "0%"]],
    ["분쿄구", ["100.0", "전년 동기 자료가 없어 비교할 수 없습니다"], ["0%"]],
    ["시나가와구", ["전년 동기 대비 -20.0%"], []],
    ["메구로구", ["전년 동기 대비 +25.0%"], []],
  ];
  for (const [ward, present, absent] of cases) {
    await choose(page, ward);
    const summary = await panel(page).innerText();
    for (const text of present) expect(summary, ward).toContain(text);
    for (const text of absent) expect(summary.split("분기별 가격 추이")[0].replace("100.0", ""), ward).not.toContain(text);
  }

  await choose(page, "시부야구");
  expect(await lineRuns(page, chart)).toHaveLength(1);
  await choose(page, "오타구");
  const broken = await lineRuns(page, chart);
  expect(broken).toHaveLength(2);
  expect(broken[1]).toBeGreaterThan(broken[0]);
  await choose(page, "다이토구");
  const single = await lineRuns(page, chart);
  expect(single).toHaveLength(1);
  expect(single[0]).toBeLessThan(30);

  await choose(page, "고토구");
  await expect(page.getByText("이 기간에 표시할 가격 자료가 없습니다")).toBeVisible();
  await choose(page, "스미다구");
  await period(page, 3).click();
  await expect(page.getByText("이 기간에 표시할 가격 자료가 없습니다")).toBeVisible();
  await period(page, 5).click();
  await expect(page.getByText("이 기간에 표시할 가격 자료가 없습니다")).toBeHidden();
  expect(await lineRuns(page, chart)).toHaveLength(1);
});

test("explorer: chart hover drives the same quarter reader", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page);
  await choose(page, "시부야구");
  await expect(reader(page)).toContainText("2026-Q2");
  const box = (await page.locator(".tv-lightweight-charts").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await expect(reader(page)).not.toContainText("2026-Q2");
});

test.describe("touch", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("explorer: mobile tap selects a quarter and 차트 보기 moves focus without auto scroll", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    const before = await page.evaluate(() => window.scrollY);
    await choose(page, "시부야구");
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
    await page.getByRole("button", { name: "차트 보기" }).tap();
    await expect(page.getByRole("heading", { name: "분기별 가격 추이" })).toBeFocused();
    await expect(page.getByRole("heading", { name: "분기별 가격 추이" })).toBeInViewport();
    const labels = await visibleLabels(page);
    expect(labels.overlaps).toEqual([]);
    expect(labels.names).toContain("시부야구");
    const chart = page.locator(".tv-lightweight-charts");
    await chart.scrollIntoViewIfNeeded();
    const box = (await chart.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width * 0.3, box.y + box.height / 2);
    await expect(reader(page)).not.toContainText("2026-Q2");
    await page.screenshot({ path: ".runtime/explorer-mobile.png", fullPage: true });
  });
});

test("explorer: narrow and 200% zoom layouts have no horizontal overflow and keep 44px controls", async ({ page }) => {
  await open(page);
  await choose(page, "시부야구");
  for (const width of [1440, 1024, 720, 320]) { // 720 = 1440 at 200% zoom
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}px`).toBe(true);
  }
  const small = await page.locator("main button:visible").evaluateAll((nodes) => nodes
    .filter((node) => node.getBoundingClientRect().height < 43.5).map((node) => node.textContent));
  expect(small).toEqual([]);
});

test("explorer: map or chart failure stays in its own area", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith("webgl") ? null : Reflect.apply(original, this, [type, ...rest]);
    } as typeof original;
  });
  await page.goto(base);
  await expect(page.getByText("지도를 표시하지 못했습니다. 위에서 구를 선택해 주세요")).toBeVisible();
  await choose(page, "시부야구");
  await expect(page.locator(".tv-lightweight-charts")).toBeVisible();

  await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
  await page.reload();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await choose(page, "시부야구");
  await expect(page.getByText("차트를 표시하지 못했습니다")).toBeVisible();
  await expect(panel(page)).toContainText("㎡당 가격 중앙값");
  await expect(panel(page)).toContainText("기준 2026-Q2");
  expect(errors).toEqual([]);
});

test("explorer: a slow server stops at five seconds, and an empty database never shows demo data", async ({ page }) => {
  rpc.setResponse({ body: createSyntheticMarketData(), delayMs: 12_000 });
  const started = Date.now();
  await page.goto(base, { waitUntil: "commit" });
  await expect(page.getByText("가격 자료를 불러오는 중입니다")).toBeVisible();
  await expect(page.getByRole("heading", { name: "가격 자료를 불러오지 못했습니다" })).toBeVisible({ timeout: 10_000 });
  expect(Date.now() - started).toBeGreaterThan(4500);
  expect(Date.now() - started).toBeLessThan(9000);
  await expect(page.locator(".ward-map")).toHaveAttribute("data-map-ready", "true");

  rpc.setResponse({ rawBody: "null" });
  await page.getByRole("button", { name: "새로고침" }).click();
  await expect(page.getByText("아직 공개된 가격 자료가 없습니다")).toBeVisible();
  await expect(page.getByText(/개발용 예시 자료/)).toHaveCount(0);
  await expect(page.getByText(/\d+([.,]\d+)?\s*(만 엔|%|건)/)).toHaveCount(0);
});

test("explorer: CSP, private values and required notices", async ({ page }) => {
  const response = await page.goto(base);
  expect(response!.headers()["content-security-policy"]).toContain("worker-src 'self' blob:");
  const html = await response!.text();
  for (const secret of [rpc.url, SYNTHETIC_ANON_KEY, "개발용 예시 자료"]) expect(html).not.toContain(secret);
  expect(html).not.toMatch(/isDemo\\?":true/);
  const main = page.getByRole("main");
  for (const text of ["국가가 직접 작성한 통계가", "XIT001", "N03", "Lightweight Charts"]) await expect(main).toContainText(text);
  await expect(page.getByText(/7건 미만 표본 부족/)).toHaveCount(0);
  await page.getByRole("button", { name: "자세히 보기" }).click();
  await expect(page.getByText(/7건 미만 표본 부족/)).toBeVisible();
});

test("explorer: five-bin legend formats repeating decimals cleanly without long fractional tails", async ({ page }) => {
  const varied = createSyntheticMarketData();
  varied.wards.forEach((ward, index) => {
    const latest = ward.points[19];
    if (latest.priceYenPerM2 === null) return;
    latest.priceYenPerM2 = 60_000_000 / 55 + index * (1_000_000 / 21);
    const prior = ward.points[15].priceYenPerM2;
    if (prior !== null) {
      ward.latestYoyPct = ((latest.priceYenPerM2 - prior) / prior) * 100;
    }
  });
  rpc.setResponse({ body: varied });
  await open(page);
  await expect(page.locator(".map-legend-bins li")).toHaveCount(5);
  const legendText = await page.getByRole("group", { name: "가격 범례" }).innerText();
  for (const token of ["낮음 → 높음", "만 엔/㎡", "이상", "미만", "이하"]) {
    expect(legendText).toContain(token);
  }
  expect(legendText).not.toMatch(/\.\d{2,}/);
});

test("explorer: 320px keeps long ward names untruncated and period round-trip syncs quarter reader", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await open(page);
  await choose(page, "에도가와구");
  await expect(select(page)).toContainText("에도가와구");
  await expect(select(page)).toContainText("江戸川区");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const labelMetrics = await select(page).locator("span").first().evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    textOverflow: getComputedStyle(el).textOverflow,
  }));
  expect(labelMetrics.scrollWidth).toBeLessThanOrEqual(labelMetrics.clientWidth + 1);
  expect(labelMetrics.textOverflow).not.toBe("ellipsis");

  await page.setViewportSize({ width: 1440, height: 1000 });
  await choose(page, "시부야구");
  await expect(reader(page)).toContainText("2026-Q2");
  for (let i = 0; i < 5; i++) {
    await page.getByRole("button", { name: "이전 분기" }).click();
  }
  await expect(reader(page)).toContainText("2025-Q1");
  await period(page, 1).click();
  await expect(reader(page)).toContainText("2026-Q2");
  await period(page, 5).click();
  await expect(reader(page)).toContainText("2026-Q2");
  await page.getByRole("button", { name: "이전 분기" }).click();
  await expect(reader(page)).toContainText("2026-Q1");
  await choose(page, "네리마구");
  await expect(reader(page)).toContainText("2026-Q2");
});
