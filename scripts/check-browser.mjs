import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

// No server, external URL, test config or environment file is loaded by this probe.
export async function checkBrowser({ root = ROOT, loadPlaywright = () => import("@playwright/test") } = {}) {
  const previousPath = process.env.PLAYWRIGHT_BROWSERS_PATH;
  process.env.PLAYWRIGHT_BROWSERS_PATH = join(root, ".runtime/browsers");
  let browser;
  try {
    const { chromium } = await loadPlaywright();
    browser = await chromium.launch({
      headless: true,
      timeout: 10000,
      args: ["--enable-unsafe-swiftshader"],
      env: { PATH: process.env.PATH, TMPDIR: tmpdir() },
    });
    const page = await browser.newPage();
    await page.setContent("<p>HARNESS_BROWSER_READY</p>", { timeout: 10000 });
    if (await page.locator("p").textContent({ timeout: 10000 }) !== "HARNESS_BROWSER_READY") {
      throw new Error("Chromium could not read its local page");
    }
    return browser.version();
  } finally {
    try {
      await browser?.close();
    } finally {
      if (previousPath === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH;
      else process.env.PLAYWRIGHT_BROWSERS_PATH = previousPath;
    }
  }
}

export async function main({ check = checkBrowser, log = console.log, error = console.error } = {}) {
  try {
    const version = await check();
    log(`HARNESS_BROWSER_OK ${version}`);
    return 0;
  } catch (failure) {
    const lines = String(failure).split("\n");
    error([...new Set(lines.filter((line, index) => index === 0 || /FATAL|Permission denied|sandbox_apply|Executable doesn't exist/.test(line)))].join("\n"));
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
