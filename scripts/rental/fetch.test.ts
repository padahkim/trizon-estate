import assert from "node:assert/strict";
import test from "node:test";
import { createPoliteClient, HaltError, IncompleteError, listUrl, USER_AGENT } from "./fetch.ts";

const html = (body = "<html></html>", init: ResponseInit = {}) => new Response(body, { status: 200, headers: { "content-type": "text/html; charset=UTF-8" }, ...init });
const robotsText = (body = "User-agent: *\nDisallow: /private\n") => new Response(body, { status: 200, headers: { "content-type": "text/plain" } });

function setup(replies: (Response | Error)[]) {
  let time = 0;
  const calls: { url: string; at: number; init: RequestInit }[] = [];
  const client = createPoliteClient({
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, at: time, init });
      const reply = replies.shift();
      if (!reply) throw new Error("unexpected request");
      if (reply instanceof Error) throw reply;
      return reply;
    }) as unknown as typeof fetch,
    sleep: async (ms) => { time += ms; }, now: () => time, random: () => 0.5,
  });
  return { client, calls };
}
const halts = (reason: string) => (error: unknown) => error instanceof HaltError && error.reason === reason;
const incomplete = (reason: string) => (error: unknown) => error instanceof IncompleteError && error.reason === reason;

test("builds only the fixed Shinjuku search URL", () => {
  const url = new URL(listUrl(3));
  assert.equal(url.origin + url.pathname, "https://suumo.jp/jj/chintai/ichiran/FR301FC001/");
  assert.deepEqual(Object.fromEntries(url.searchParams), { ar: "030", bs: "040", ta: "13", sc: "13104", cb: "0.0", ct: "21.0", co: "1",
    et: "9999999", mb: "30", mt: "9999999", cn: "9999999", ts: "1", po1: "12", pc: "50", page: "3" });
  for (const page of [0, -1, 1.5, 201, NaN]) assert.throws(() => listUrl(page));
});

test("spaces every request start, including concurrent calls, and sends an honest minimal header set", async () => {
  const { client, calls } = setup([robotsText(), html("1"), html("2")]);
  await client.robots();
  assert.deepEqual(await Promise.all([client.listPage(1), client.listPage(2)]), ["1", "2"]);
  assert.deepEqual(calls.map((call) => call.at), [0, 12500, 25000]);
  for (const { init } of calls) {
    assert.deepEqual(init.headers, { "User-Agent": USER_AGENT });
    assert.equal(init.redirect, "manual");
    assert.ok(init.signal);
  }
});

test("honors a longer crawl delay", async () => {
  const { client, calls } = setup([robotsText("User-agent: *\nCrawl-delay: 30\n"), html()]);
  await client.robots();
  await client.listPage(1);
  assert.equal(calls[1].at, 32500);
});

test("never requests a list before robots.txt allows it", async () => {
  const early = setup([]);
  await assert.rejects(early.client.listPage(1), incomplete("ROBOTS_NOT_CHECKED"));
  const denied = setup([robotsText("User-agent: *\nDisallow: /jj/chintai/ichiran/\n")]);
  await assert.rejects(denied.client.robots(), halts("ROBOTS_DISALLOWED"));
  await assert.rejects(denied.client.listPage(1), halts("ROBOTS_DISALLOWED"));
  const missing = setup([new Response("", { status: 404 })]);
  await assert.rejects(missing.client.robots(), incomplete("HTTP_404"));
  const refused = setup([new Response("", { status: 403 })]);
  await assert.rejects(refused.client.robots(), halts("HTTP_403"));
  assert.deepEqual([early, denied, missing, refused].map((s) => s.calls.length), [0, 1, 1, 1]);
});

test("refusals and redirects halt without retry and block later requests", async () => {
  for (const status of [301, 302, 307, 401, 403, 407, 429, 451]) {
    const { client, calls } = setup([robotsText(), new Response(null, { status, headers: { location: "https://example.invalid/" } })]);
    await client.robots();
    await assert.rejects(client.listPage(1), halts(`HTTP_${status}`));
    await assert.rejects(client.listPage(2), halts(`HTTP_${status}`));
    assert.equal(calls.length, 2);
  }
  const { client } = setup([robotsText(), new Response("", { status: 503, headers: { "retry-after": "60" } })]);
  await client.robots();
  await assert.rejects(client.listPage(1), halts("HTTP_503_RETRY_AFTER"));
});

test("other client errors fail once while network errors and 5xx get three spaced attempts", async () => {
  const gone = setup([robotsText(), new Response("", { status: 410 })]);
  await gone.client.robots();
  await assert.rejects(gone.client.listPage(1), incomplete("HTTP_410"));
  assert.equal(gone.calls.length, 2);

  const recovered = setup([robotsText(), new Error("secret detail"), new Response("", { status: 500 }), html("ok")]);
  await recovered.client.robots();
  assert.equal(await recovered.client.listPage(1), "ok");
  assert.deepEqual(recovered.calls.map((call) => call.at), [0, 12500, 25000, 37500]);

  const down = setup([robotsText(), new Error("secret detail"), new Error("secret detail"), new Error("secret detail")]);
  await down.client.robots();
  await assert.rejects(down.client.listPage(1), (error: Error) => incomplete("NETWORK")(error) && !String(error.message).includes("secret"));
  assert.equal(down.calls.length, 4);
});

test("rejects non-HTML and oversized bodies without exposing them", async () => {
  const json = setup([robotsText(), new Response("{}", { headers: { "content-type": "application/json" } })]);
  await json.client.robots();
  await assert.rejects(json.client.listPage(1), incomplete("CONTENT_TYPE"));
  const large = setup([robotsText(), html("x".repeat(5 * 1024 * 1024 + 1))]);
  await large.client.robots();
  await assert.rejects(large.client.listPage(1), incomplete("BODY_TOO_LARGE"));
});
