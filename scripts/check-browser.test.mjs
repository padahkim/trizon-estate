import assert from "node:assert/strict";
import { test } from "node:test";
import { checkBrowser, main } from "./check-browser.mjs";

function fakeBrowser({ text = "HARNESS_BROWSER_READY" } = {}) {
  const calls = { closed: false, content: null, launch: null };
  const browser = {
    version: () => "test-chromium",
    newPage: async () => ({
      setContent: async (content) => { calls.content = content; },
      locator: () => ({ textContent: async () => text }),
    }),
    close: async () => { calls.closed = true; },
  };
  const loadPlaywright = async () => {
    calls.browsersPath = process.env.PLAYWRIGHT_BROWSERS_PATH;
    return { chromium: { launch: async (options) => { calls.launch = options; return browser; } } };
  };
  return { calls, loadPlaywright };
}

test("checks a local page using project Chromium without passing operator secrets", async () => {
  const priorPath = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const priorSecret = process.env.MLIT_API_KEY;
  process.env.MLIT_API_KEY = "synthetic-operator-secret";
  try {
    const { calls, loadPlaywright } = fakeBrowser();
    assert.equal(await checkBrowser({ root: "/test-project", loadPlaywright }), "test-chromium");
    assert.equal(calls.browsersPath, "/test-project/.runtime/browsers");
    assert.equal(calls.launch.env.MLIT_API_KEY, undefined);
    assert.equal(calls.launch.env.NEXT_PUBLIC_SUPABASE_URL, undefined);
    assert.ok(calls.launch.timeout <= 10000);
    assert.match(calls.content, /HARNESS_BROWSER_READY/);
    assert.equal(calls.closed, true);
  } finally {
    if (priorPath === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH;
    else process.env.PLAYWRIGHT_BROWSERS_PATH = priorPath;
    if (priorSecret === undefined) delete process.env.MLIT_API_KEY;
    else process.env.MLIT_API_KEY = priorSecret;
  }
});

test("does not accept a browser that launches but cannot read its local page", async () => {
  const { calls, loadPlaywright } = fakeBrowser({ text: "unexpected" });
  await assert.rejects(checkBrowser({ root: "/test-project", loadPlaywright }), /local page/i);
  assert.equal(calls.closed, true);
});

test("permission failure never emits a success marker", async () => {
  const messages = [];
  const result = await main({
    check: async () => { throw new Error("bootstrap_check_in MachPortRendezvousServer Permission denied (1100)"); },
    log: (message) => messages.push(message),
    error: (message) => messages.push(message),
  });
  assert.equal(result, 1);
  assert.match(messages.join("\n"), /Permission denied/);
  assert.doesNotMatch(messages.join("\n"), /HARNESS_BROWSER_OK/);
});

test("success marker is emitted only after browser verification completes", async () => {
  const messages = [];
  assert.equal(await main({ check: async () => "test-chromium", log: (message) => messages.push(message) }), 0);
  assert.deepEqual(messages, ["HARNESS_BROWSER_OK test-chromium"]);
});
