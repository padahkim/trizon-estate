import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { ageYears, floorNumber } from "./current.ts";
import { judgeCuts } from "./judge.ts";
import { openStore } from "./store.ts";
import type { RentalRow } from "./types.ts";
import { parseAccess, parseYen } from "./values.ts";

function row(id: string, rent: string, overrides: Partial<RentalRow> = {}): RentalRow {
  return { id, sourceIds: ["1"], building: "합성맨션Ａ", address: "東京都新宿区合成町", kind: "賃貸マンション", floor: "3階", layout: "1SLDK", areaM2: 40,
    access: [parseAccess("合成線/合成駅 歩10分"), parseAccess("合成線/別駅 歩4分")], ageRaw: "築9年", storiesRaw: "", rent: parseYen(rent), fee: parseYen("-"),
    deposit: parseYen("-"), keyMoney: parseYen("-"), detailUrl: "https://example.invalid/", ...overrides };
}

function setup(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), "rental-current-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "rental.sqlite");
  let day = 1;
  const add = (rows: RentalRow[]) => {
    const store = openStore(path);
    try {
      const at = new Date(Date.UTC(2026, 11, day++, 3)), runId = store.beginRun(at);
      store.commitRun(runId, rows, judgeCuts({ runId, history: store.loadHistory(), rows }), { finishedAt: at, pagesFetched: 1, pagesExpected: 1, rowsSeen: rows.length });
    } finally { store.close(); }
  };
  const read = (sql: string) => {
    const db = new DatabaseSync(path);
    try { return db.prepare(sql).all().map((r) => ({ ...r })); } finally { db.close(); }
  };
  return { path, add, read };
}

test("reads floors and building age", () => {
  assert.deepEqual(["3階", "2-2階", "B1階", "地下1階", "1-2階", "-", ""].map(floorNumber), [3, 2, -1, -1, 1, null, null]);
  assert.deepEqual(["新築", "築9年", "築99年以上", "不明"].map(ageYears), [0, 9, 99, null]);
});

test("the newest run becomes flat rows with the active cut", (t) => {
  const { add, read } = setup(t);
  add([row("a", "20万円"), row("b", "10万円", { floor: "4階" })]);
  add([row("a", "18万円")]);
  assert.deepEqual(read("SELECT id, total, walk, layout_group, kind, floor_number, age, first_day, cut_kind, cut_before, cut_day, cut_percent FROM current"),
    [{ id: "a", total: 180000, walk: 4, layout_group: "1LDK", kind: "mansion", floor_number: 3, age: 9, first_day: "2026-12-01",
      cut_kind: "confirmed", cut_before: 200000, cut_day: "2026-12-02", cut_percent: 10 }]);
  add([row("a", "18万円")]);
  assert.equal(read("SELECT cut_day FROM current")[0].cut_day, "2026-12-02");
  add([row("a", "19万円")]);
  assert.equal(read("SELECT cut_kind FROM current")[0].cut_kind, null);
});

test("unchanged listings keep one observation even when advertisers change", (t) => {
  const { add, read } = setup(t);
  add([row("a", "20万円")]);
  add([row("a", "20万円", { sourceIds: ["2"] })]);
  add([]);
  add([row("a", "20万円")]);
  assert.deepEqual(read("SELECT run_id, to_run FROM observations ORDER BY run_id"), [{ run_id: 1, to_run: 2 }, { run_id: 4, to_run: 4 }]);
});

test("version 1 data is merged without losing cuts", (t) => {
  const { path, add, read } = setup(t);
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE runs (id INTEGER PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT, day_jst TEXT NOT NULL, status TEXT NOT NULL,
      requested INTEGER NOT NULL DEFAULT 0, pages_fetched INTEGER NOT NULL DEFAULT 0, pages_expected INTEGER, rows_seen INTEGER NOT NULL DEFAULT 0, reason TEXT) STRICT;
    CREATE TABLE listings (id TEXT PRIMARY KEY, first_seen_run INTEGER NOT NULL REFERENCES runs(id), last_seen_run INTEGER NOT NULL REFERENCES runs(id), missed_runs INTEGER NOT NULL DEFAULT 0) STRICT;
    CREATE TABLE observations (listing_id TEXT NOT NULL REFERENCES listings(id), run_id INTEGER NOT NULL REFERENCES runs(id), row_json TEXT NOT NULL, total INTEGER, PRIMARY KEY (listing_id, run_id)) STRICT;
    CREATE TABLE events (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, run_id INTEGER NOT NULL, listing_id TEXT NOT NULL, previous_listing_id TEXT REFERENCES listings(id),
      before_yen INTEGER, after_yen INTEGER, detail TEXT NOT NULL, FOREIGN KEY (listing_id, run_id) REFERENCES observations(listing_id, run_id)) STRICT;
    CREATE TABLE halt (id INTEGER PRIMARY KEY CHECK (id = 1), reason TEXT, at TEXT NOT NULL) STRICT;
    PRAGMA user_version = 1;`);
  for (const [id, status] of [[1, "complete"], [2, "incomplete"], [3, "complete"], [4, "complete"]] as const) {
    db.prepare("INSERT INTO runs(id, started_at, day_jst, status) VALUES (?, '', ?, ?)").run(id, `2026-11-0${id}`, status);
  }
  db.exec("INSERT INTO listings VALUES ('a', 1, 4, 0)");
  for (const [run, rent] of [[1, "20万円"], [3, "20万円"], [4, "18万円"]] as const) {
    db.prepare("INSERT INTO observations VALUES ('a', ?, ?, ?)").run(run, JSON.stringify(row("a", rent)), parseYen(rent).yen);
  }
  db.exec("INSERT INTO events VALUES (1, 'confirmed', 4, 'a', NULL, 200000, 180000, '')");
  db.close();
  assert.throws(() => openStore(path, { readOnly: true }), /version/i);
  openStore(path).close();
  assert.deepEqual(read("SELECT run_id, to_run, total FROM observations"), [{ run_id: 1, to_run: 3, total: 200000 }, { run_id: 4, to_run: 4, total: 180000 }]);
  assert.equal(read("SELECT cut_before FROM current")[0].cut_before, 200000);
  add([row("a", "17万円")]);
  assert.equal(read("SELECT count(*) AS n FROM events")[0].n, 2);
});

test("a cut does not follow an ID that now describes another room", (t) => {
  const { add, read } = setup(t);
  const cut = () => read("SELECT cut_kind, initial_cut FROM current")[0];
  add([row("a", "20万円", { deposit: parseYen("20万円") })]);
  add([row("a", "18万円")]);
  assert.deepEqual(cut(), { cut_kind: "confirmed", initial_cut: 1 });
  add([row("a", "17万円", { building: "다른맨션" })]);
  assert.deepEqual(cut(), { cut_kind: null, initial_cut: 0 });
  add([row("a", "17万円")]);
  assert.deepEqual(cut(), { cut_kind: null, initial_cut: 0 });
  add([row("a", "16万円")]);
  assert.deepEqual(cut(), { cut_kind: "confirmed", initial_cut: 0 });
});

test("an initial-cost badge ends when the cost goes back up", (t) => {
  const { add, read } = setup(t);
  add([row("a", "20万円", { deposit: parseYen("20万円") })]);
  add([row("a", "20万円")]);
  add([row("a", "20万円", { deposit: parseYen("20万円") })]);
  assert.equal(read("SELECT initial_cut FROM current")[0].initial_cut, 0);
});

test("version 2 data keeps its history and gains advertiser periods", (t) => {
  const { path, add, read } = setup(t);
  add([row("a", "20万円")]);
  add([row("a", "18万円")]);
  const db = new DatabaseSync(path);
  db.exec("DROP TABLE advertisers; PRAGMA user_version = 2");
  db.close();
  openStore(path).close();
  assert.deepEqual(read("SELECT run_id, to_run, source_ids FROM advertisers"), [{ run_id: 1, to_run: 1, source_ids: '["1"]' }, { run_id: 2, to_run: 2, source_ids: '["1"]' }]);
  assert.equal(read("SELECT cut_before FROM current")[0].cut_before, 200000);
  add([row("a", "17万円")]);
  assert.equal(read("SELECT count(*) AS n FROM events")[0].n, 2);
});

test("with an unknown deposit, the badge follows the cost that actually fell", (t) => {
  const { add, read } = setup(t);
  const badge = () => read("SELECT initial_cut FROM current")[0].initial_cut;
  const costs = (keyMoney: string) => [row("a", "20万円", { deposit: parseYen("不明"), keyMoney: parseYen(keyMoney) })];
  add(costs("10万円"));
  add(costs("-"));
  assert.equal(badge(), 1);
  add(costs("-"));
  assert.equal(badge(), 1);
  add(costs("10万円"));
  assert.equal(badge(), 0);
});
