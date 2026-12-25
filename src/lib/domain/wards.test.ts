import { expect, test } from "vitest";
import { isWardCode, WARDS, WARD_CODES } from "./wards";

test("pairs every Tokyo special ward code with its Korean and Japanese name", () => {
  expect(WARDS.map(({ code, nameKo, nameJa }) => [code, nameKo, nameJa])).toEqual([
    ["13101", "지요다구", "千代田区"], ["13102", "주오구", "中央区"],
    ["13103", "미나토구", "港区"], ["13104", "신주쿠구", "新宿区"],
    ["13105", "분쿄구", "文京区"], ["13106", "다이토구", "台東区"],
    ["13107", "스미다구", "墨田区"], ["13108", "고토구", "江東区"],
    ["13109", "시나가와구", "品川区"], ["13110", "메구로구", "目黒区"],
    ["13111", "오타구", "大田区"], ["13112", "세타가야구", "世田谷区"],
    ["13113", "시부야구", "渋谷区"], ["13114", "나카노구", "中野区"],
    ["13115", "스기나미구", "杉並区"], ["13116", "도시마구", "豊島区"],
    ["13117", "기타구", "北区"], ["13118", "아라카와구", "荒川区"],
    ["13119", "이타바시구", "板橋区"], ["13120", "네리마구", "練馬区"],
    ["13121", "아다치구", "足立区"], ["13122", "가쓰시카구", "葛飾区"],
    ["13123", "에도가와구", "江戸川区"],
  ]);
  expect(WARD_CODES).toEqual(WARDS.map(({ code }) => code));
  expect(new Set(WARD_CODES).size).toBe(23);
  expect(WARD_CODES.every(isWardCode)).toBe(true);
});

test.each(["13100", "13124", "13101 ", "013101", 13101, null, undefined, "toString"])(
  "does not coerce or accept a code outside the 23 wards: %j", (input) => {
    expect(isWardCode(input)).toBe(false);
  },
);
