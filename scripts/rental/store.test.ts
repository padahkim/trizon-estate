import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { defaultDatabasePath, openStore, type CutEvent } from "./store.ts";
import type { RentalRow } from "./types.ts";
import { parseAccess, parseYen } from "./values.ts";

const start = new Date("2026-12-20T14:59:59Z");
const next = new Date("2026-12-20T15:00:00Z");
const counts = { finishedAt: next, pagesFetched: 2, pagesExpected: 2, rowsSeen: 3 };

function row(id: string, overrides: Partial<RentalRow> = {}): RentalRow {
  return {
    id, sourceIds: ["900000000002"], building: "합성맨션 'A'", address: "합성주소 A",
    kind: "賃貸マンション", floor: "3階", layout: "1K", areaM2: 35,
    access: [parseAccess("合成線/合成駅 歩10分")], ageRaw: "築9年", storiesRaw: "5階建",
    rent: parseYen("17万円"), fee: parseYen("10000円"),
    deposit: parseYen("-"), keyMoney: parseYen("不明"),
    detailUrl: `https://example.invalid/${id}/`, ...overrides,
  };
}

function memory(t: TestContext) {
  const store = openStore(":memory:");
  t.after(() => store.close());
  return store;
}

function temporary(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), "rental-store-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test("records explicit timestamps and JST request day, including failed or halted requests", (t) => {
  const store = memory(t);
  const first = store.beginRun(start);
  assert.equal(store.lastRequestedDay(), null);
  assert.deepEqual(store.listRuns(), [{ id: first, startedAt: start.toISOString(), finishedAt: null,
    dayJst: "2026-12-20", status: "running", pagesFetched: 0, pagesExpected: null, rowsSeen: 0, reason: null }]);
  store.markRequested(first);
  store.failRun(first, "incomplete", "NETWORK", counts);
  const second = store.beginRun(next);
  assert.equal(store.lastRequestedDay(), "2026-12-20");
  store.markRequested(second);
  store.failRun(second, "halted", "DENIED", { ...counts, pagesExpected: null });
  assert.equal(store.lastRequestedDay(), "2026-12-21");
  assert.deepEqual(store.listRuns().map(({ status, reason, finishedAt, pagesFetched, pagesExpected, rowsSeen }) =>
    ({ status, reason, finishedAt, pagesFetched, pagesExpected, rowsSeen })), [
    { status: "incomplete", reason: "NETWORK", finishedAt: next.toISOString(), pagesFetched: 2, pagesExpected: 2, rowsSeen: 3 },
    { status: "halted", reason: "DENIED", finishedAt: next.toISOString(), pagesFetched: 2, pagesExpected: null, rowsSeen: 3 },
  ]);
});

test("complete runs preserve observed identity, source IDs, money raw/null values and missing counts", (t) => {
  const store = memory(t);
  const a = row("synthetic-a");
  const b = row("synthetic-b");
  const first = store.beginRun(start);
  store.commitRun(first, [a, b], [], counts);
  const bad = store.beginRun(next);
  store.failRun(bad, "incomplete", "PARTIAL", counts);
  assert.deepEqual(store.loadHistory().map((h) => h.missedRuns), [0, 0]);
  const changed = row(a.id, { building: "합성맨션 B", address: "합성주소 B", floor: "4階", kind: "합성구조", areaM2: 40,
    sourceIds: ["900000000003"], rent: parseYen("不明") });
  const third = store.beginRun(next);
  store.commitRun(third, [changed], [], counts);
  const [historyA, historyB] = store.loadHistory();
  assert.deepEqual(historyA.row, changed);
  assert.equal(historyA.firstSeenRun, first);
  assert.equal(historyA.lastSeenRun, third);
  assert.equal(historyA.missedRuns, 0);
  assert.deepEqual(historyA.observations.map(({ runId, listingId, building, address, floor, kind, areaM2, sourceIds, rent, fee, deposit, keyMoney, total }) =>
    ({ runId, listingId, building, address, floor, kind, areaM2, sourceIds, rent, fee, deposit, keyMoney, total })),
    [a, changed].map((r, i) => ({ runId: [first, third][i], listingId: r.id, building: r.building, address: r.address,
      floor: r.floor, kind: r.kind, areaM2: r.areaM2, sourceIds: r.sourceIds, rent: r.rent, fee: r.fee,
      deposit: r.deposit, keyMoney: r.keyMoney, total: i === 0 ? 180000 : null })));
  assert.equal(historyB.missedRuns, 1);
  const fourth = store.beginRun(next);
  store.commitRun(fourth, [b], [], counts);
  assert.deepEqual(store.loadHistory().map((h) => h.missedRuns), [1, 0]);
  assert.equal(store.listRuns().at(-1)?.status, "complete");
});

test("foreign key failure rolls back observations, listings, missed counts, events and run completion", (t) => {
  const store = memory(t);
  const first = store.beginRun(start);
  store.commitRun(first, [row("synthetic-a")], [], counts);
  const second = store.beginRun(next);
  const before = store.loadHistory();
  const valid: CutEvent = { kind: "confirmed", runId: second, listingId: "synthetic-b", previousListingId: null,
    before: 180000, after: 170000, detail: "synthetic" };
  assert.throws(() => store.commitRun(second, [row("synthetic-b")], [valid, { ...valid, listingId: "absent" }], counts));
  assert.deepEqual(store.loadHistory(), before);
  assert.deepEqual(store.listEvents(), []);
  assert.equal(store.listRuns().at(-1)?.status, "running");
  store.failRun(second, "incomplete", "WRITE_FAILED", counts);
  assert.deepEqual(store.loadHistory(), before);
  assert.throws(() => store.commitRun(second, [], [], counts));
});

test("event uniqueness includes null previous IDs and persists relisted pairs across runs", (t) => {
  const store = memory(t);
  const a = row("synthetic-a");
  const b = row("synthetic-b");
  const first = store.beginRun(start);
  store.commitRun(first, [a], [], counts);
  for (let i = 0; i < 2; i++) {
    const runId = store.beginRun(next);
    const event: CutEvent = { kind: "confirmed", runId, listingId: b.id, previousListingId: null, before: 180000, after: 170000, detail: "synthetic" };
    const relisted: CutEvent = { ...event, kind: "relisted", previousListingId: a.id };
    const initial: CutEvent = { ...event, kind: "initial-cost" };
    store.commitRun(runId, [b], [event, event, relisted, relisted, initial, initial], counts);
  }
  assert.deepEqual(store.listEvents().map((e) => e.kind), ["confirmed", "relisted", "initial-cost", "confirmed", "initial-cost"]);
});

test("private file creation, reopening, read-only mode and halt persistence", (t) => {
  const directory = temporary(t);
  const path = join(directory, "nested", "personal", "rental.sqlite");
  assert.equal(defaultDatabasePath(directory), join(directory, "Library", "Application Support", "personal-rental", "rental.sqlite"));
  assert.throws(() => openStore(path, { readOnly: true }));
  assert.equal(existsSync(join(directory, "nested")), false);
  const store = openStore(path);
  try {
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.equal(statSync(join(directory, "nested")).mode & 0o777, 0o700);
    assert.equal(statSync(join(directory, "nested", "personal")).mode & 0o777, 0o700);
    assert.equal(store.getHalt(), null);
    store.setHalt("DENIED", start);
    const id = store.beginRun(start);
    store.markRequested(id);
    store.commitRun(id, [row("synthetic-a")], [], counts);
  } finally { store.close(); }
  const reader = openStore(path, { readOnly: true });
  try {
    assert.deepEqual(reader.getHalt(), { reason: "DENIED", at: start.toISOString() });
    assert.equal(reader.lastRequestedDay(), "2026-12-20");
    assert.equal(reader.loadHistory().length, 1);
    assert.throws(() => reader.clearHalt(next));
    assert.throws(() => reader.beginRun(next));
  } finally { reader.close(); }
  const writer = openStore(path);
  try { writer.clearHalt(next); assert.equal(writer.getHalt(), null); } finally { writer.close(); }
  const raw = new DatabaseSync(path, { readOnly: true });
  try { assert.equal(raw.prepare("PRAGMA user_version").get()?.user_version, 1); } finally { raw.close(); }
});

test("rejects relative and repository paths, including through symlink ancestors", (t) => {
  const directory = temporary(t);
  const link = join(directory, "repo-link");
  const root = resolve(import.meta.dirname, "../..");
  symlinkSync(root, link);
  assert.throws(() => openStore("relative.sqlite"), /absolute/i);
  assert.throws(() => openStore(join(root, "unused-rental-store", "db.sqlite")), /repository/i);
  assert.throws(() => openStore(join(link, "unused-rental-store", "db.sqlite")), /repository/i);
  assert.equal(existsSync(join(root, "unused-rental-store")), false);
});

test("unknown schema version is rejected without changes", (t) => {
  const path = join(temporary(t), "unknown.sqlite");
  const raw = new DatabaseSync(path);
  raw.exec("PRAGMA user_version = 99; CREATE TABLE unrelated (value TEXT)");
  raw.close();
  const before = readFileSync(path);
  assert.throws(() => openStore(path), /version/i);
  assert.throws(() => openStore(path, { readOnly: true }), /version/i);
  assert.deepEqual(readFileSync(path), before);
});
