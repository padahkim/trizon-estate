import assert from "node:assert/strict";
import test from "node:test";
import { judgeCuts } from "./judge.ts";
import { openStore } from "./store.ts";
import type { CutEvent } from "./store.ts";
import type { RentalRow } from "./types.ts";
import { parseYen } from "./values.ts";

const now = new Date("2026-12-20T03:00:00Z");
const counts = { finishedAt: now, pagesFetched: 1, pagesExpected: 1, rowsSeen: 1 };

function row(id: string, overrides: Partial<RentalRow> = {}): RentalRow {
  return { id, sourceIds: [], building: "합성맨션A", address: "합성주소A", kind: "賃貸マンション", floor: "3階", layout: "1LDK",
    areaM2: 40, access: [], ageRaw: "", storiesRaw: "", rent: parseYen("17万円"), fee: parseYen("10000円"),
    deposit: parseYen("17万円"), keyMoney: parseYen("17万円"), detailUrl: "https://example.invalid/", ...overrides };
}
const priced = (id: string, rent: string, overrides: Partial<RentalRow> = {}) => row(id, { rent: parseYen(rent), ...overrides });

// Replay complete runs through the real store; returns the events each run newly persisted.
function replay(runs: RentalRow[][]): CutEvent[][] {
  const store = openStore(":memory:");
  try {
    return runs.map((rows) => {
      const runId = store.beginRun(now);
      store.commitRun(runId, rows, judgeCuts({ runId, history: store.loadHistory(), rows }), counts);
      return store.listEvents().filter((event) => event.runId === runId);
    });
  } finally { store.close(); }
}
const kinds = (runs: RentalRow[][]) => replay(runs).map((events) => events.map((event) => event.kind));

test("confirms only a lower monthly total for the same ID and identity", () => {
  const [first, second] = replay([[priced("a", "17万円")], [priced("a", "16万円")]]);
  assert.deepEqual(first, []);
  assert.equal(second.length, 1);
  assert.deepEqual({ ...second[0], detail: "" }, { kind: "confirmed", runId: 2, listingId: "a", previousListingId: null, before: 180000, after: 170000, detail: "" });
  assert.deepEqual(kinds([[priced("a", "17万円")], [priced("a", "17万円")], [priced("a", "18万円")]]), [[], [], []]);
});

test("a rent cut offset by the management fee is not a cut", () => {
  assert.deepEqual(kinds([[priced("a", "17万円")], [priced("a", "16万円", { fee: parseYen("20000円") })]]), [[], []]);
  assert.deepEqual(kinds([[priced("a", "17万円")], [priced("a", "17万円", { fee: parseYen("-") })]]), [[], ["confirmed"]]);
});

test("identity changes and unknown totals never produce a cut or skip to an older observation", () => {
  for (const change of [{ building: "합성맨션B" }, { address: "합성주소B" }, { floor: "4階" }, { layout: "1DK" }, { areaM2: 41 }]) {
    assert.deepEqual(kinds([[row("a")], [priced("a", "15万円", change)]]), [[], []]);
  }
  assert.deepEqual(kinds([[row("a")], [priced("a", "不明")], [priced("a", "15万円")]]), [[], [], []]);
});

test("a listing that returns after one absence is compared with its last observation", () => {
  assert.deepEqual(kinds([[row("a")], [], [priced("a", "16万円")]]), [[], [], ["confirmed"]]);
});

test("a next-day relisting waits until the old ID is absent twice and is stored once", () => {
  const b = priced("b", "16万円");
  const result = replay([[row("a")], [b], [b], [b]]);
  assert.deepEqual(result.map((events) => events.map((event) => event.kind)), [[], [], ["relisted"], []]);
  assert.deepEqual({ ...result[2][0], detail: "" }, { kind: "relisted", runId: 3, listingId: "b", previousListingId: "a", before: 180000, after: 170000, detail: "" });
});

test("relisting compares the new ID's first total, so a later cut is only a confirmed cut", () => {
  assert.deepEqual(kinds([[row("a")], [row("b")], [priced("b", "16万円")]]), [[], [], ["confirmed"]]);
});

test("a late relisting is judged on its first sight and an absent new ID is deferred", () => {
  const b = priced("b", "16万円");
  assert.deepEqual(kinds([[row("a")], [], [b]]), [[], [], ["relisted"]]);
  assert.deepEqual(kinds([[row("a")], [b], [], [b]]), [[], [], [], ["relisted"]]);
});

test("equal, more expensive or unknown relistings are ignored", () => {
  for (const rent of ["17万円", "18万円", "不明"]) assert.deepEqual(kinds([[row("a")], [], [priced("b", rent)]]), [[], [], []]);
});

test("IDs ever shown together are treated as different rooms", () => {
  const c = priced("c", "15万円");
  assert.deepEqual(kinds([[row("a"), row("b")], [], [c], [c]]), [[], [], [], []]);
  assert.deepEqual(kinds([[row("a")], [], [priced("b", "16万円"), c]]), [[], [], []]);
});

test("unknown floors are excluded from relisting", () => {
  for (const floor of ["-", ""]) assert.deepEqual(kinds([[row("a", { floor })], [], [priced("b", "16万円", { floor })]]), [[], [], []]);
});

test("uses only the most recent predecessor, even while it is still pending", () => {
  const b = priced("b", "15万円"), c = priced("c", "16万円");
  // c is cheaper than a but dearer than its direct predecessor b.
  const result = replay([[row("a")], [], [b], [c], [c], [c]]);
  assert.deepEqual(result.map((events) => events.map((e) => [e.previousListingId, e.listingId])), [[], [], [["a", "b"]], [], [], []]);
});

test("initial cost cuts are separate, combined per listing and may accompany a confirmed cut", () => {
  const [, only] = replay([[row("a")], [row("a", { deposit: parseYen("-"), keyMoney: parseYen("8.5万円") })]]);
  assert.equal(only.length, 1);
  assert.deepEqual([only[0].kind, only[0].before, only[0].after], ["initial-cost", 340000, 85000]);
  assert.match(only[0].detail, /보증금/);
  assert.match(only[0].detail, /사례금/);
  assert.deepEqual(kinds([[row("a")], [priced("a", "16万円", { deposit: parseYen("-") })]]), [[], ["confirmed", "initial-cost"]]);
  const [, partial] = replay([[row("a", { deposit: parseYen("不明") })], [row("a", { deposit: parseYen("不明"), keyMoney: parseYen("-") })]]);
  assert.deepEqual([partial[0].kind, partial[0].before, partial[0].after], ["initial-cost", null, null]);
});

test("output order does not depend on input order", () => {
  const store = openStore(":memory:");
  try {
    const first = [row("a"), row("b", { floor: "4階" }), row("c", { floor: "5階" })];
    store.commitRun(store.beginRun(now), first, [], counts);
    const rows = first.map((r) => ({ ...r, rent: parseYen("16万円"), deposit: parseYen("-") }));
    const history = store.loadHistory();
    assert.deepEqual(judgeCuts({ runId: 2, history, rows }), judgeCuts({ runId: 2, history: [...history].reverse(), rows: [...rows].reverse() }));
  } finally { store.close(); }
});
