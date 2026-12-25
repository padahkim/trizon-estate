import assert from "node:assert/strict";
import test from "node:test";
import { monthlyTotal, normalizeText, parseAccess, parseArea, parseYen } from "./values.ts";

test("normalizes Unicode and whitespace without guessing text equivalence", () => {
  assert.equal(normalizeText("　合成ﾏﾝｼｮﾝＡ\n\t １号館　"), "合成マンションA 1号館");
  assert.notEqual(normalizeText("合成マンション A"), normalizeText("合成マンションA"));
});

test("parses whole yen amounts exactly and preserves the raw text", () => {
  const cases: [string, number][] = [
    ["20.7万円", 207000], ["43万円", 430000], ["0.0001万円", 1],
    ["15000円", 15000], ["１５，０００円", 15000], ["　２０．５万円　", 205000],
    ["1,234.5678万円", 12345678], ["-", 0], ["－", 0], ["0円", 0],
  ];
  for (const [raw, yen] of cases) assert.deepEqual(parseYen(raw), { raw, yen });
});

test("keeps missing, fractional-yen, ambiguous and malformed amounts unknown", () => {
  for (const raw of ["", "　", "不明", "相談", "20万円〜", "20万円/予定", "-1円", "1e4円", "1,50円", "1 500円", "0.00001万円", "1.5円", "9007199254740992円"]) {
    assert.deepEqual(parseYen(raw), { raw, yen: null });
  }
});

test("parses positive area with superscript spacing and full-width notation", () => {
  for (const raw of ["40.01m2", "40.01m 2", "４０．０１ｍ２", "40.01㎡", " 40.01 m² "]) {
    assert.equal(parseArea(raw), 40.01);
  }
  assert.equal(parseArea("1,234.5m2"), 1234.5);
  for (const raw of ["", "0m2", "-35m2", "35", "35m2以上", "35m2〜40m2", "3e1m2", "3,5m2", "Infinitym2"]) {
    assert.equal(parseArea(raw), null);
  }
});

test("extracts station, line and direct walking minutes while retaining original text", () => {
  const raw = " 合成線／合成駅　歩１０分 ";
  assert.deepEqual(parseAccess(raw), { raw, line: "合成線", station: "合成駅", walkMinutes: 10 });
  assert.equal(parseAccess("合成線/合成駅 歩1分").walkMinutes, 1);
});

test("bus access and unknown or ambiguous walking times do not become direct walks", () => {
  const raw = "合成線/合成駅 バス12分 (停歩3分)";
  assert.deepEqual(parseAccess(raw), { raw, line: "合成線", station: "合成駅", walkMinutes: null });
  for (const input of ["合成線/合成駅 歩10分以上", "合成線/合成駅 歩-1分", "合成線/合成駅 歩3-5分", "合成線/合成駅", "歩3分", "不明"]) {
    assert.equal(parseAccess(input).walkMinutes, null);
  }
  assert.deepEqual(parseAccess(""), { raw: "", line: null, station: null, walkMinutes: null });
});

test("monthly total includes management fees and propagates unknown values", () => {
  assert.equal(monthlyTotal(parseYen("20.5万円"), parseYen("2000円")), 207000);
  assert.equal(monthlyTotal(parseYen("18万円"), parseYen("-")), 180000);
  assert.equal(monthlyTotal(parseYen("不明"), parseYen("-")), null);
  assert.equal(monthlyTotal(parseYen("18万円"), parseYen("")), null);
  assert.equal(monthlyTotal(parseYen("9007199254740991円"), parseYen("1円")), null);
});

test("removes terminal control and bidirectional override characters", () => {
  assert.equal(normalizeText("합성\u001b[31m맨션\u0007\u009b\u202eA\u2066"), "합성[31m맨션A");
  assert.equal(normalizeText("합성\n\t맨션"), "합성 맨션");
});
