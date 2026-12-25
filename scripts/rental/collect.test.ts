import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { collect } from "./collect.ts";
import { HaltError, IncompleteError } from "./fetch.ts";
import { buildingHtml, listHtml, rowHtml } from "./fixtures.ts";
import { openStore } from "./store.ts";

const address = "東京都新宿区合成町";
const id = (n: number) => `jnc_9${String(n).padStart(11, "0")}`;
type Row = Parameters<typeof rowHtml>[0];
const page = (current: number, last: number, rows: Row[], place = address) => listHtml({
  currentPage: current, linkedPages: last > 1 ? [last] : [],
  buildings: rows.length ? buildingHtml(rows.map((row) => rowHtml(row)), { address: place }) : "",
});

function setup(t: TestContext) {
  const store = openStore(":memory:");
  t.after(() => store.close());
  let day = 1;
  const requests: string[] = [];
  const run = (pages: (string | Error)[], robots: string | Error = "") => collect({
    store, now: () => new Date(Date.UTC(2026, 11, day, 3)),
    client: {
      robots: async () => { requests.push("robots"); if (robots instanceof Error) throw robots; return robots; },
      listPage: async (n) => { requests.push(String(n)); const reply = pages[n - 1]; if (!reply || reply instanceof Error) throw reply ?? new Error("missing"); return reply; },
    },
  });
  return { store, run, requests, nextDay: () => { day += 1; } };
}

test("collects pages in order, keeps in-scope and unknown rows, and runs once per Japanese day", async (t) => {
  const { store, run, requests, nextDay } = setup(t);
  const pages = [page(1, 2, [{ id: id(1) }, { id: id(2), layout: "2LDK" }]), page(2, 2, [{ id: id(1), rent: "16万円" }, { id: id(3), rent: "相談" }])];
  const result = await run(pages);
  assert.deepEqual([result.outcome, result.pages, result.rows, result.duplicates, result.stored], ["complete", 2, 3, 1, 2]);
  assert.deepEqual(requests, ["robots", "1", "2"]);
  assert.deepEqual(store.loadHistory().map((h) => [h.row.id, h.row.rent.yen]), [[id(1), 160000], [id(3), null]]);
  assert.equal((await run(pages)).outcome, "already-ran");
  assert.equal(requests.length, 3);
  nextDay();
  const next = await run([page(1, 1, [{ id: id(1), rent: "15万円" }])]);
  assert.deepEqual(next.events, { confirmed: 1, relisted: 0, "initial-cost": 0 });
});

test("a known listing that leaves the collection range is still observed, not missing", async (t) => {
  const { store, run, nextDay } = setup(t);
  await run([page(1, 1, [{ id: id(1) }])]);
  nextDay();
  await run([page(1, 1, [{ id: id(1), rent: "20.9万円" }])]);
  assert.equal(store.loadHistory()[0].missedRuns, 0);
  assert.equal(store.loadHistory()[0].observations.length, 2);
});

test("partial or suspicious runs leave history untouched and count as the day's attempt", async (t) => {
  const cases: [string, string[]][] = [
    ["PAGE_MISMATCH", [page(1, 2, [{}]), page(1, 2, [{}])]],
    ["EMPTY_PAGE", [page(1, 2, [{}]), page(2, 2, [])]],
    ["PARSE_PROBLEM", [page(1, 1, [{ area: "?" }])]],
    ["PAGE_COUNT_CHANGED", [page(1, 3, [{}]), page(2, 9, [{}])]],
    ["NO_ROWS", [page(1, 1, [])]],
    ["OUT_OF_AREA", [page(1, 1, [{}], "東京都渋谷区合成町")]],
    ["PAGE_LIMIT", [page(1, 121, [{}])]],
    ["NOT_A_LIST", ["<html><body>maintenance</body></html>"]],
  ];
  for (const [reason, pages] of cases) {
    const { store, run, requests } = setup(t);
    const result = await run(pages);
    assert.deepEqual([result.outcome, result.reason], ["incomplete", reason]);
    assert.deepEqual(store.loadHistory(), []);
    assert.equal(store.listRuns()[0].status, "incomplete");
    assert.equal(requests.length, pages.length + 1, reason);
    assert.equal((await run(pages)).outcome, "already-ran");
  }
  const { store, run } = setup(t);
  assert.equal((await run([new IncompleteError("NETWORK")])).reason, "NETWORK");
  assert.equal(store.getHalt(), null);
  const other = setup(t);
  assert.equal((await other.run([new Error("private detail")])).reason, "UNEXPECTED");
});

test("a refusal or challenge halts every later day until the user clears it", async (t) => {
  for (const [reason, pages, robots] of [
    ["HTTP_403", [new HaltError("HTTP_403")], ""], ["ROBOTS_DISALLOWED", [], new HaltError("ROBOTS_DISALLOWED")],
    ["CHALLENGE", ["<html><body><h1>CAPTCHA</h1></body></html>"], ""],
  ] as [string, (string | Error)[], string | Error][]) {
    const { store, run, requests, nextDay } = setup(t);
    assert.deepEqual([(await run(pages, robots)).outcome, store.getHalt()?.reason], ["halted", reason]);
    const sent = requests.length;
    nextDay();
    assert.equal((await run([page(1, 1, [{}])])).outcome, "already-halted");
    assert.equal(requests.length, sent);
    store.clearHalt(new Date());
    assert.equal((await run([page(1, 1, [{}])])).outcome, "complete");
  }
});

test("marks an interrupted earlier run incomplete", async (t) => {
  const { store, run } = setup(t);
  store.beginRun(new Date("2026-11-30T03:00:00Z"));
  await run([page(1, 1, [{}])]);
  assert.deepEqual(store.listRuns().map((r) => [r.status, r.reason]), [["incomplete", "INTERRUPTED"], ["complete", null]]);
});
