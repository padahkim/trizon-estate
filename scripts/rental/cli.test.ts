import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { runCli } from "./cli.ts";
import { HaltError } from "./fetch.ts";
import { buildingHtml, listHtml, rowHtml } from "./fixtures.ts";
import { openStore } from "./store.ts";

function setup(t: TestContext, page: () => string = () => listHtml({ buildings: buildingHtml([rowHtml()], { address: "東京都新宿区合成町" }) })) {
  const directory = mkdtempSync(join(tmpdir(), "rental-cli-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const db = join(directory, "data", "rental.sqlite");
  const lines: string[] = [];
  let requests = 0;
  const run = (...args: string[]) => runCli(args, {
    home: directory, out: (line) => lines.push(line), now: () => new Date("2026-12-20T03:00:00Z"),
    client: () => ({ robots: async () => { requests += 1; return ""; }, listPage: async () => { requests += 1; return page(); } }),
  });
  return { directory, db, lines, run, requests: () => requests };
}

test("rejects unknown arguments before touching data and shows help", async (t) => {
  const { directory, db, run, lines, requests } = setup(t);
  for (const args of [[], ["other"], ["collect", "--force"], ["collect", "--db"], ["collect", "--db", "relative.sqlite"], ["collect", "--details"], ["report", "--confirm"], ["collect", "--db", db, "--db", db]]) {
    assert.equal(await run(...args), 2, args.join(" "));
  }
  assert.equal(await run("--help"), 0);
  assert.equal(await run("collect", "--help"), 0);
  assert.match(lines.join("\n"), /rental:collect/);
  assert.equal(requests(), 0);
  assert.equal(existsSync(join(directory, "data")), false);
  assert.equal(existsSync(join(directory, "Library")), false);
});

test("collects without printing listing data, releases the lock and uses the default path", async (t) => {
  const { directory, db, run, lines, requests } = setup(t);
  assert.equal(await run("collect", "--db", db), 0);
  assert.equal(await run("collect", "--db", db), 0);
  assert.equal(requests(), 2);
  assert.match(lines.join("\n"), /오늘은 이미/);
  assert.doesNotMatch(lines.join("\n"), /합성맨션|jnc_|suumo\.jp|合成/);
  assert.equal(existsSync(`${db}.lock`), false);
  assert.equal(await run("collect"), 0);
  assert.equal(existsSync(join(directory, "Library/Application Support/personal-rental/rental.sqlite")), true);
});

test("does not start while another process holds the lock", async (t) => {
  const { db, run, requests } = setup(t);
  openStore(db).close();
  writeFileSync(`${db}.lock`, String(process.ppid));
  assert.equal(await run("collect", "--db", db), 1);
  assert.equal(requests(), 0);
});

test("halt uses exit code 3 until explicitly confirmed", async (t) => {
  const { db, run, requests, lines } = setup(t, () => { throw new HaltError("HTTP_403"); });
  assert.equal(await run("collect", "--db", db), 3);
  const sent = requests();
  assert.equal(await run("collect", "--db", db), 3);
  assert.equal(requests(), sent);
  assert.equal(await run("resume", "--db", db), 3);
  assert.match(lines.at(-1)!, /HTTP_403/);
  assert.equal(await run("resume", "--confirm", "--db", db), 0);
  const store = openStore(db, { readOnly: true });
  try { assert.equal(store.getHalt(), null); } finally { store.close(); }
});

test("report and resume do not create a missing database", async (t) => {
  const { directory, db, run, lines } = setup(t);
  assert.equal(await run("report", "--db", db), 0);
  assert.equal(await run("resume", "--confirm", "--db", db), 0);
  assert.match(lines.join("\n"), /수집 기록이 없습니다/);
  assert.equal(existsSync(join(directory, "data")), false);
  await run("collect", "--db", db);
  assert.equal(await run("report", "--db", db, "--details"), 0);
});

test("a scheduled run stays silent once the day was tried", async (t) => {
  const { db, run, lines, requests } = setup(t);
  assert.equal(await run("collect", "--db", db), 0);
  const [sent, printed] = [requests(), lines.length];
  assert.equal(await run("collect", "--scheduled", "--db", db), 0);
  assert.deepEqual([requests(), lines.length], [sent, printed]);
  const store = openStore(db, { readOnly: true });
  try { assert.equal(store.listRuns().length, 1); } finally { store.close(); }
});

test("a scheduled run waits for the network and does not use up the day while offline", async (t) => {
  const { directory, db, lines } = setup(t);
  let checks = 0, waited = 0, requests = 0, onlineAfter = Infinity;
  const run = () => runCli(["collect", "--scheduled", "--db", db], {
    home: directory, out: (line) => lines.push(line), now: () => new Date("2026-12-20T03:00:00Z"),
    online: async () => ++checks > onlineAfter, sleep: async (ms) => { waited += ms; },
    client: () => ({ robots: async () => { requests += 1; return ""; },
      listPage: async () => listHtml({ buildings: buildingHtml([rowHtml()], { address: "東京都新宿区合成町" }) }) }),
  });
  assert.equal(await run(), 0);
  assert.deepEqual([checks, waited, requests, existsSync(db)], [30, 290_000, 0, false]);
  assert.match(lines.at(-1)!, /오늘 횟수는 쓰지 않았습니다/);
  checks = 0; onlineAfter = 2;
  assert.equal(await run(), 0);
  assert.equal(requests, 1);
  assert.match(lines.at(-1)!, /확정 인하/);
});

test("a scheduled run stops before any network check while halted", async (t) => {
  const { directory, db, lines } = setup(t);
  const store = openStore(db);
  try { store.setHalt("HTTP_403", new Date("2026-12-19T03:00:00Z")); } finally { store.close(); }
  let contacts = 0;
  const contact = async () => { contacts += 1; return ""; };
  assert.equal(await runCli(["collect", "--scheduled", "--db", db], {
    home: directory, out: (line) => lines.push(line), now: () => new Date("2026-12-20T03:00:00Z"),
    online: async () => { contacts += 1; return true; }, client: () => ({ robots: contact, listPage: contact }),
  }), 3);
  assert.equal(contacts, 0);
  assert.match(lines.join("\n"), /중단된 상태.*HTTP_403/);
});
