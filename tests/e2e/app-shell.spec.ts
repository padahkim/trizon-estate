import { expect, test } from "@playwright/test";

test("app-shell: Korean dark shell works on desktop and narrow screens without invented statistics", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page).toHaveTitle(/도쿄 23구 맨션 가격/);
  await expect(page.locator("html")).toHaveAttribute("lang", "ko");
  await expect(page.getByRole("banner")).toContainText("trizon estate");
  await expect(page.getByRole("heading", { level: 1, name: "도쿄 23구 맨션 가격" })).toBeVisible();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(30, 30, 30)");
  await expect(page.getByText(/개발용 예시 자료/)).toHaveCount(0);
  await expect(page.getByText(/\d+([.,]\d+)?\s*(만 엔|%|건)/)).toHaveCount(0);
  const notes = page.getByRole("link", { name: "자료 설명" });
  await notes.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#data-notes$/);
  await expect(page.getByRole("heading", { name: "자료를 읽는 방법" })).toBeInViewport();
  for (const width of [1440, 640, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  expect(errors).toEqual([]);
});
