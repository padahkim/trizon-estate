import assert from "node:assert/strict";
import test from "node:test";
import { buildingHtml, listHtml, rowHtml } from "./fixtures.ts";
import { ListPageError, parseListPage } from "./list-parser.ts";
import { parseAccess, parseYen } from "./values.ts";

test("extracts the permitted fields across multiple buildings and tbody groups", () => {
  const page = parseListPage(listHtml({
    buildings: buildingHtml([
      rowHtml({ sourceIds: ["900000000011", "900000000012"] }),
      rowHtml({ id: "jnc_900000000002", floor: "B1階", area: "35.5㎡" }),
    ]) + buildingHtml([
      rowHtml({ id: "jnc_900000000003", floor: "1-2階" }),
      rowHtml({ id: "jnc_900000000004", floor: "-" }),
    ], { name: "합성맨션B", address: "합성주소B", age: "新築" }),
    advertisedCount: "98,765件",
    currentPage: 2,
    linkedPages: [1, 3, 10],
  }));

  assert.equal(page.currentPage, 2);
  assert.equal(page.lastPage, 10);
  assert.equal(page.advertisedCount, 98765);
  assert.deepEqual(page.problems, []);
  assert.equal(page.rows.length, 4);
  assert.deepEqual(page.rows[0], {
    id: "jnc_900000000001",
    sourceIds: ["900000000011", "900000000012"],
    building: "합성맨션A",
    address: "합성주소A",
    kind: "賃貸マンション",
    floor: "6階",
    layout: "1LDK",
    areaM2: 42.25,
    access: [
      parseAccess("合成線/合成駅 歩8分"),
      parseAccess("合成別線/合成別駅 バス10分"),
    ],
    ageRaw: "築8年",
    storiesRaw: "10階建",
    rent: parseYen("16.5万円"),
    fee: parseYen("8000円"),
    deposit: parseYen("-"),
    keyMoney: parseYen("16.5万円"),
    detailUrl: "https://suumo.jp/chintai/jnc_900000000001/",
  });
  assert.deepEqual(page.rows.map((row) => row.floor), ["6階", "B1階", "1-2階", "-"]);
  assert.equal(page.rows[1].areaM2, 35.5);
  assert.equal(page.rows[2].building, "합성맨션B");
  assert.equal(page.rows[2].address, "합성주소B");
  assert.equal(page.rows[2].ageRaw, "新築");
});

test("keeps raw unknown money values and only retains valid bc values", () => {
  const page = parseListPage(listHtml({
    buildings: buildingHtml([rowHtml({
      rent: " 不明 ",
      fee: "",
      deposit: "相談",
      keyMoney: "-",
      sourceIds: ["900000000011", "invalid", "900000000012"],
      href: "/chintai/jnc_900000000001/?synthetic=1#sample",
    })]),
  }));
  assert.deepEqual(page.problems, []);
  assert.equal(page.rows.length, 1);
  const [row] = page.rows;
  assert.deepEqual(row.rent, { raw: " 不明 ", yen: null });
  assert.deepEqual(row.fee, { raw: "", yen: null });
  assert.deepEqual(row.deposit, { raw: "相談", yen: null });
  assert.deepEqual(row.keyMoney, { raw: "-", yen: 0 });
  assert.deepEqual(row.sourceIds, ["900000000011", "900000000012"]);
  assert.equal(row.detailUrl, "https://suumo.jp/chintai/jnc_900000000001/");
});

test("drops invalid required fields and reports only field names and one-based row positions", () => {
  const page = parseListPage(listHtml({
    buildings: buildingHtml([
      rowHtml({ href: "/chintai/invalid-synthetic-id/" }),
      rowHtml({ layout: " " }),
      rowHtml({ area: "40m2以上" }),
      rowHtml({ id: "jnc_900000000004" }),
    ]) + buildingHtml([rowHtml()], { name: "" })
      + buildingHtml([rowHtml()], { address: "" })
      + buildingHtml([rowHtml()], { kind: "" }),
  }));
  assert.deepEqual(page.rows.map((row) => row.id), ["jnc_900000000004"]);
  assert.deepEqual(page.problems, [
    "id:1", "layout:2", "areaM2:3", "building:5", "address:6", "kind:7",
  ]);
});

test("ignores promotional buildings following the recommended-property heading", () => {
  const page = parseListPage(listHtml({
    afterList: '<section><h2>希望の条件に近い物件</h2>'
      + buildingHtml([rowHtml({ id: "jnc_900000000002" }), rowHtml({ area: "" })])
      + "</section>",
  }));
  assert.deepEqual(page.rows.map((row) => row.id), ["jnc_900000000001"]);
  assert.deepEqual(page.problems, []);
});

test("ignores a promotional list with a plain div heading even when the main list is empty", () => {
  const page = parseListPage(listHtml({
    buildings: "",
    advertisedCount: "0件",
    afterList: "<section><div>希望の条件に近い物件</div>"
      + buildingHtml([rowHtml({ id: "jnc_900000000002" })])
      + "</section>",
  }));
  assert.deepEqual(page, {
    currentPage: 1, lastPage: 1, advertisedCount: 0, rows: [], problems: [],
  });
});

test("handles one page, last page, missing counts and empty marked lists", () => {
  const single = parseListPage(listHtml());
  assert.equal(single.currentPage, 1);
  assert.equal(single.lastPage, 1);

  const last = parseListPage(listHtml({ currentPage: 5, linkedPages: [1, 4] }));
  assert.equal(last.currentPage, 5);
  assert.equal(last.lastPage, 5);

  assert.equal(parseListPage(listHtml({ advertisedCount: null })).advertisedCount, null);
  assert.equal(parseListPage(listHtml({ advertisedCount: "不明" })).advertisedCount, null);
  assert.deepEqual(parseListPage(listHtml({ buildings: "", advertisedCount: "0件" })), {
    currentPage: 1, lastPage: 1, advertisedCount: 0, rows: [], problems: [],
  });
});

test("classifies non-list pages without including their content in error messages", () => {
  const cases = [
    ["<title>CAPTCHA</title><p>합성 비공개 정보</p>", "CHALLENGE"],
    ["<h1>アクセス確認</h1>", "CHALLENGE"],
    ["<div>アクセスの確認</div>", "CHALLENGE"],
    ['<title>ログイン</title><form><input type="password"></form>', "LOGIN"],
    ["<h1>합성 비공개 정보</h1>", "NOT_A_LIST"],
  ] as const;
  for (const [html, code] of cases) {
    assert.throws(() => parseListPage(html), (error: unknown) =>
      error instanceof ListPageError && error.code === code && error.message === code);
  }
});

test("recognizes a marked list even with login and challenge-related markup", () => {
  const page = parseListPage(listHtml({
    beforeList: '<a href="/login">ログイン</a><form><input type="password"></form>'
      + '<div class="g-recaptcha"></div>',
  }));
  assert.equal(page.rows.length, 1);
});

test("does not execute scripts embedded in synthetic list HTML", () => {
  const page = parseListPage(listHtml({
    afterList: '<script>document.querySelector(".cassetteitem").remove()</script>',
  }));
  assert.equal(page.rows.length, 1);
});

test("reads the advertised count when the marker also contains a nested tooltip", () => {
  const page = parseListPage(listHtml({ advertisedCount: "98765<span>件</span> <span class=\"tip\">掲載している物件総数です。</span>" }));
  assert.equal(page.advertisedCount, 98765);
});
