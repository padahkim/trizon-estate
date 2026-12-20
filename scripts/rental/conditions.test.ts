import assert from "node:assert/strict";
import test from "node:test";
import { inCollectionScope, matchesDesired, nearestWalkMinutes } from "./conditions.ts";
import type { RentalRow } from "./types.ts";
import { parseAccess, parseYen } from "./values.ts";

function row(overrides: Partial<RentalRow> = {}): RentalRow {
  return {
    id: "jnc_900000000001", sourceIds: ["900000000002"],
    building: "합성맨션A", address: "합성주소A", kind: "賃貸マンション",
    floor: "3階", layout: "1K", areaM2: 35,
    access: [parseAccess("合成線/合成駅 歩10分")], ageRaw: "築9年", storiesRaw: "5階建",
    rent: parseYen("17万円"), fee: parseYen("10000円"),
    deposit: parseYen("-"), keyMoney: parseYen("-"),
    detailUrl: "https://suumo.jp/chintai/jnc_900000000001/",
    ...overrides,
  };
}

test("collection includes exact monthly total and area boundaries without a walking restriction", () => {
  const boundary = row({ rent: parseYen("20万円"), fee: parseYen("7000円"), areaM2: 31.5, access: [] });
  assert.equal(inCollectionScope(boundary), "in");
  assert.equal(inCollectionScope({ ...boundary, fee: parseYen("7001円") }), "out");
  assert.equal(inCollectionScope({ ...boundary, areaM2: 31.49 }), "out");
  assert.equal(inCollectionScope({ ...boundary, access: [parseAccess("合成線/合成駅 歩30分")] }), "in");
});

test("collection unknown applies only when the other conditions qualify", () => {
  for (const amounts of [{ rent: parseYen("") }, { fee: parseYen("不明") }]) {
    assert.equal(inCollectionScope(row(amounts)), "unknown");
    assert.equal(inCollectionScope(row({ ...amounts, areaM2: 31 })), "out");
    assert.equal(inCollectionScope(row({ ...amounts, kind: "賃貸アパート" })), "out");
    assert.equal(inCollectionScope(row({ ...amounts, layout: "2DK" })), "out");
  }
});

test("desired conditions include exactly 180000 yen, 35 square meters and 10 minutes", () => {
  assert.equal(matchesDesired(row()), true);
  assert.equal(matchesDesired(row({ fee: parseYen("10001円") })), false);
  assert.equal(matchesDesired(row({ areaM2: 34.99 })), false);
  assert.equal(matchesDesired(row({ access: [parseAccess("合成線/合成駅 歩11分")] })), false);
  assert.equal(matchesDesired(row({ kind: "賃貸アパート" })), false);
  assert.equal(matchesDesired(row({ rent: parseYen("不明") })), false);
  assert.equal(matchesDesired(row({ fee: parseYen("") })), false);
  assert.equal(matchesDesired(row({ access: [] })), false);
});

test("all six desired layouts including S types qualify by default; studio is opt-in", () => {
  for (const layout of ["1K", "1DK", "1LDK", "1SK", "1SDK", "1SLDK"]) {
    assert.equal(inCollectionScope(row({ layout })), "in");
    assert.equal(matchesDesired(row({ layout })), true);
  }
  const studio = row({ layout: "ワンルーム" });
  assert.equal(inCollectionScope(studio), "in");
  assert.equal(matchesDesired(studio), false);
  assert.equal(matchesDesired(studio, { includeStudio: true }), true);
  for (const layout of ["2K", "2LDK", "1R", "", "1LDK+S"]) {
    assert.equal(inCollectionScope(row({ layout })), "out");
    assert.equal(matchesDesired(row({ layout }), { includeStudio: true }), false);
  }
});

test("nearest station uses minimum direct walk and ignores unknown and bus access", () => {
  const access = [
    parseAccess("合成線/合成駅 歩14分"),
    parseAccess("合成線/合成駅 バス10分 停歩1分"),
    parseAccess("不明"),
    parseAccess("合成線/合成駅 歩10分"),
  ];
  assert.equal(nearestWalkMinutes(row({ access })), 10);
  assert.equal(matchesDesired(row({ access })), true);
  assert.equal(nearestWalkMinutes(row({ access: access.slice(1, 3) })), null);
  assert.equal(matchesDesired(row({ access: access.slice(1, 3) })), false);
  assert.equal(nearestWalkMinutes(row({ access: [] })), null);
});
