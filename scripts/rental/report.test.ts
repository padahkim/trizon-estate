import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { judgeCuts } from "./judge.ts";
import { buildReport, formatReport } from "./report.ts";
import { openStore } from "./store.ts";
import type { RentalRow } from "./types.ts";
import { parseAccess, parseYen } from "./values.ts";

const counts = (at: Date) => ({ finishedAt: at, pagesFetched: 1, pagesExpected: 1, rowsSeen: 1 });
function row(id: string, floor: string, overrides: Partial<RentalRow> = {}): RentalRow {
  return { id, sourceIds: [`s-${id}`], building: "합성맨션A", address: "합성주소A", kind: "賃貸マンション", floor, layout: "1LDK",
    areaM2: 40, access: [parseAccess("合成線/合成駅 歩5分")], ageRaw: "", storiesRaw: "", rent: parseYen("17万円"), fee: parseYen("-"),
    deposit: parseYen("-"), keyMoney: parseYen("-"), detailUrl: `https://example.invalid/${id}`, ...overrides };
}
function setup(t: TestContext) {
  const store = openStore(":memory:");
  t.after(() => store.close());
  let day = 1;
  const add = (rows: RentalRow[]) => {
    const at = new Date(Date.UTC(2026, 11, day++, 3)), runId = store.beginRun(at);
    store.commitRun(runId, rows, judgeCuts({ runId, history: store.loadHistory(), rows }), counts(at));
  };
  const fail = (status: "incomplete" | "halted", reason: string) => {
    const at = new Date(Date.UTC(2026, 11, day++, 3));
    store.failRun(store.beginRun(at), status, reason, counts(at));
  };
  return { store, add, fail };
}

test("compares jnc and bc persistence only for identities unique on both sides", (t) => {
  const { store, add, fail } = setup(t);
  add([row("a", "1階"), row("b", "2階"), row("c", "3階"), row("d1", "4階"), row("d2", "4階"), row("gone", "5階")]);
  fail("incomplete", "NETWORK");
  add([row("a", "1階"), row("b2", "2階", { sourceIds: ["s-b", "x"] }), row("c2", "3階"), row("d1", "4階"), row("new", "6階")]);
  const report = buildReport(store);
  assert.deepEqual(report.retention, [{ fromRun: 1, toRun: 3, compared: 3, sameId: 1, sharedSource: 2 }]);
  assert.deepEqual(report.runs, { complete: 2, incomplete: 1, halted: 0, running: 0, reasons: { NETWORK: 1 }, completeDays: 2, lastComplete: "2026-12-03T03:00:00.000Z" });
  const text = formatReport(report);
  assert.match(text, /1\/3/);
  assert.match(text, /2\/3/);
  assert.match(text, /사라진 매물은 포함하지 않/);
});

test("counts the latest complete run by desired, S type, studio and unknown totals", (t) => {
  const { store, add } = setup(t);
  add([row("a", "1階"), row("s", "2階", { layout: "1SLDK" }), row("r", "3階", { layout: "ワンルーム" }), row("u", "4階", { rent: parseYen("相談") }),
    row("wide", "5階", { rent: parseYen("20万円") }), row("over", "6階", { rent: parseYen("20.9万円") })]);
  assert.deepEqual(buildReport(store).latest, { collected: 6, desired: 2, desiredS: 1, studioExtra: 1, unknownTotal: 1,
    layouts: { "1LDK": 4, "1SLDK": 1, "ワンルーム": 1 } });
});

test("does not judge with fewer than two complete runs and never shows 0% for an empty comparison", (t) => {
  const { store, add } = setup(t);
  assert.match(formatReport(buildReport(store)), /아직 판단할 수 없음/);
  add([row("a", "1階")]);
  assert.match(formatReport(buildReport(store)), /아직 판단할 수 없음/);
  add([row("b", "2階")]);
  const text = formatReport(buildReport(store));
  assert.match(text, /비교 불가/);
  assert.doesNotMatch(text, /\b0(?:\.0)?%/);
});

test("lists cuts by kind, hides listing details by default and labels relistings as presumed", (t) => {
  const { store, add } = setup(t);
  add([row("a", "1階"), row("b", "2階"), row("x", "3階", { rent: parseYen("20万円") })]);
  add([row("a", "1階", { rent: parseYen("16万円") }), row("x", "3階", { rent: parseYen("19万円") })]);
  add([row("a", "1階", { rent: parseYen("16万円") }), row("b2", "2階", { rent: parseYen("15万円") })]);
  const report = buildReport(store);
  assert.deepEqual(report.cuts, { confirmed: { total: 2, desired: 1 }, relisted: { total: 1, desired: 1 }, "initial-cost": { total: 0, desired: 0 } });
  const plain = formatReport(report);
  assert.doesNotMatch(plain, /합성맨션|example\.invalid/);
  const detailed = formatReport(report, { details: true });
  assert.match(detailed, /재등록 추정.*합성맨션A.*170,000.*150,000.*example\.invalid\/b2/);
});

test("does not print control characters from already stored text", (t) => {
  const { store, add } = setup(t);
  const building = "합성\u001b]0;x\u0007맨션";
  add([row("a", "1階", { building })]);
  add([row("a", "1階", { building, rent: parseYen("16万円") })]);
  const text = formatReport(buildReport(store), { details: true });
  assert.match(text, /맨션/);
  assert.doesNotMatch(text, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/);
});

test("advertiser IDs are compared as seen in each run, even when nothing else changed", (t) => {
  const { store, add } = setup(t);
  add([row("a", "1階", { sourceIds: ["111111111111"] })]);
  add([row("a", "1階", { sourceIds: ["222222222222"] })]);
  add([row("a", "1階", { sourceIds: ["222222222222", "333333333333"] })]);
  assert.deepEqual(buildReport(store).retention.map((pair) => [pair.sameId, pair.sharedSource]), [[1, 0], [1, 1]]);
  assert.deepEqual(store.loadHistory()[0].observations.map((seen) => [seen.runId, seen.toRun, seen.sourceIds.length]), [[1, 1, 1], [2, 2, 1], [3, 3, 2]]);
});
