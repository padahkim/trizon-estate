import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { createSyntheticMarketData } from "../../src/lib/dev/market-fixture";
import { rental, writeRentalDays } from "../fixtures/rental-db";
import { startRpcServer, SYNTHETIC_ANON_KEY } from "../fixtures/rpc-server";

// Runs the production build made by Playwright's webServer in rental mode with invented listings.
let rpc: Awaited<ReturnType<typeof startRpcServer>>, server: ChildProcess, base: string, directory: string;

test.beforeAll(async () => {
  directory = mkdtempSync(join(tmpdir(), "rental-e2e-"));
  const db = join(directory, "rental.sqlite");
  const many = Array.from({ length: 60 }, (_, i) => rental(i + 10, { layout: "ワンルーム", areaM2: 20, price: "8万円" }));
  writeRentalDays(db, [[rental(1, { price: "17万円" }), rental(2, { price: "20万円" }), ...many], [rental(1, { price: "16万円" }), rental(2, { price: "20万円" }), ...many]]);
  rpc = await startRpcServer({ body: createSyntheticMarketData() });
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as { port: number };
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["scripts/run-next.ts", "start", "--rental", "--rental-db", db, "--port", String(port)], {
    env: { PATH: process.env.PATH, NODE_ENV: "production", SUPABASE_URL: rpc.url, SUPABASE_ANON_KEY: SYNTHETIC_ANON_KEY }, stdio: "ignore",
  });
  await expect.poll(() => fetch(`${base}/geo/tokyo-wards.geojson`).then((r) => r.status, () => 0), { timeout: 15_000 }).toBe(200);
});

test.afterAll(async () => {
  if (server && server.exitCode === null) { const exited = once(server, "exit"); server.kill("SIGTERM"); await exited; }
  await rpc?.close();
  rmSync(directory, { recursive: true, force: true });
});

test("the normal build has no rental switch and no rental data", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "임대", exact: true })).toHaveCount(0);
  for (const path of ["/api/rental", "/api/rental/history?id=jnc_900000000001"]) expect((await request.get(path)).status()).toBe(404);
});

test("local mode loads rentals on demand, filters them and keeps one map", async ({ page, request }) => {
  const calls: string[] = [], errors: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/api/rental")) calls.push(r.url()); });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base);
  await expect(page.locator(".ward-map")).toHaveAttribute("data-map-ready", "true");
  expect(calls).toEqual([]);
  await page.getByRole("combobox", { name: "구 선택" }).click();
  await page.getByPlaceholder("구 이름 검색").fill("시부야구");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("combobox", { name: "구 선택" })).toContainText("시부야구");
  await page.getByRole("button", { name: "1년", exact: true }).click();
  await expect(page.getByRole("button", { name: "1년", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.locator(".ward-map canvas").evaluate((canvas) => { (canvas as HTMLElement).dataset.kept = "yes"; });
  await page.getByRole("button", { name: "임대", exact: true }).click();
  await expect(page.locator(".ward-map")).toHaveAttribute("aria-label", /임대 제공 지도/);
  await expect(page.getByRole("combobox", { name: "구 선택" })).toHaveCount(0);
  const list = page.getByRole("region", { name: "신주쿠구 임대 매물" });
  await expect(list).toContainText("62건");
  const lastCollected = list.locator("p", { hasText: "마지막 정상 수집" });
  await expect(lastCollected).toBeVisible();
  const ordered = await lastCollected.evaluate((node) => {
    const form = document.querySelector('form[aria-label="매물 조건"]');
    return Boolean(form && (node.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
  expect(ordered).toBe(true);
  await page.getByRole("link", { name: "자료 설명" }).click();
  await expect(page.locator("#data-notes")).toBeVisible();
  await expect(page.locator("#data-notes")).toContainText("SUUMO");
  await expect(page.locator("#data-notes")).toBeFocused();
  await expect(list.getByRole("listitem").first()).toContainText("−10,000엔");
  await list.getByRole("button", { name: "내 조건 넣기" }).click();
  await expect(list.getByText("1건", { exact: true })).toBeVisible();
  await list.getByRole("button", { name: "자세히" }).click();
  await expect(list.getByRole("list", { name: "관측한 월 합계" })).toContainText("18만 엔");
  await list.getByRole("button", { name: "초기화" }).click();
  await list.getByRole("button", { name: "다음" }).click();
  await expect(list).toContainText("2 / 2");
  for (const width of [1440, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), String(width)).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const pendingWard = (await page.locator('.ward-map-label[data-ward-code="13112"]').boundingBox())!;
  await page.mouse.click(pendingWard.x + pendingWard.width / 2, pendingWard.y + pendingWard.height / 2);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("신주쿠구 임대 매물");
  await page.getByRole("button", { name: "매매", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("도쿄 23구 맨션 가격");
  await expect(page.locator(".ward-map canvas")).toHaveAttribute("data-kept", "yes");
  await expect(page.getByRole("combobox", { name: "구 선택" })).toContainText("시부야구");
  await expect(page.getByRole("button", { name: "1년", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect((await request.get(`${base}/api/rental`, { headers: { host: "evil.example" } })).status()).toBe(404);
  expect(errors).toEqual([]);
});
