import { expect, test } from "vitest";
import { EMPTY_FILTERS, filtersToQuery, kindOf, layoutGroup, MY_FILTERS, parseQuery } from "./contract";

test("groups layouts and folds S types into the base layout", () => {
  expect(["ワンルーム", "1K", "1SK", "1SDK", "1SLDK", "2DK", "2SLDK", "3LDK", "5K", "1LK", ""].map(layoutGroup))
    .toEqual(["1R", "1K", "1K", "1DK", "1LDK", "2K", "2LDK", "3+", "3+", null, null]);
  expect(["賃貸マンション", "賃貸アパート", "賃貸一戸建て"].map(kindOf)).toEqual(["mansion", "apartment", "house"]);
});

test("filters survive a round trip", () => {
  const filters = { ...MY_FILTERS, dropsOnly: true, noKeyMoney: true, maxArea: 45.5, text: "東新宿", sort: "per-m2" as const };
  expect(parseQuery(filtersToQuery(filters))).toEqual({ filters, page: 1 });
  expect(parseQuery(new URLSearchParams("page=3"))).toEqual({ filters: EMPTY_FILTERS, page: 3 });
});

test("rejects unknown names, repeated names and values outside the allowlist", () => {
  for (const query of ["sql=1", "page=0", "page=1.5", "maxTotal=-1", "maxTotal=1e9", "maxTotal=", "layouts=9K", "layouts=1K,1K",
    "kinds=", "sort=total;drop", "dropsOnly=0", "maxWalk=1&maxWalk=2", `text=${"x".repeat(61)}`, "constructor=1"]) {
    expect(parseQuery(new URLSearchParams(query)), query).toBeNull();
  }
});
