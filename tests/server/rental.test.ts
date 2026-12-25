import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { EMPTY_FILTERS, MY_FILTERS, type RentalFilters, type RentalPage } from "../../src/lib/rental/contract";
import { parseYen } from "../../scripts/rental/values";
import { rental, rentalId, writeRentalDays } from "../fixtures/rental-db";

vi.mock("server-only", () => ({}));
const { findRentals, isLocalRequest, priceHistory, rentalEnabled } = await import("../../src/lib/server/rental");
const { GET } = await import("../../src/app/api/rental/route");
const history = await import("../../src/app/api/rental/history/route");

let directory: string, environment: Record<string, string>;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "rental-web-test-"));
  environment = { TRIZON_RENTAL: "1", TRIZON_RENTAL_DB: join(directory, "rental.sqlite") };
});
afterEach(() => { rmSync(directory, { recursive: true, force: true }); vi.unstubAllEnvs(); });

const find = (filters: Partial<RentalFilters> = {}, page = 1) => findRentals({ ...EMPTY_FILTERS, ...filters }, page, environment) as RentalPage;
const numbers = (result: RentalPage) => result.items.map((item) => Number(item.id.slice(-3)));

test("each condition limits the list and unknown values never pass a limit", () => {
  writeRentalDays(environment.TRIZON_RENTAL_DB, [[
    rental(1), rental(2, { price: "9万円", areaM2: 20, layout: "ワンルーム", kind: "賃貸アパート", ageRaw: "築40年", floor: "1階" }),
    rental(3, { price: "30万円", areaM2: 70, layout: "3LDK", keyMoney: { raw: "1万円", yen: 10000 }, ageRaw: "新築", floor: "10階", building: "Ｓｋｙ合成" }),
    rental(4, { rent: { raw: "相談", yen: null }, access: [] }),
  ]]);
  const cases: [Partial<RentalFilters>, number[]][] = [
    [{ sort: "cheap" }, [2, 1, 3, 4]], [{ maxTotal: 160000, sort: "cheap" }, [2, 1]], [{ minTotal: 160000, sort: "cheap" }, [1, 3]],
    [{ minArea: 40, maxArea: 69 }, [1, 4]], [{ layouts: ["1R", "3+"], sort: "cheap" }, [2, 3]], [{ kinds: ["apartment"] }, [2]],
    [{ maxWalk: 5, sort: "cheap" }, [2, 1, 3]], [{ maxAge: 10, sort: "cheap" }, [1, 3, 4]], [{ minFloor: 2, sort: "large" }, [3, 1, 4]],
    [{ noKeyMoney: true, sort: "cheap" }, [2, 1, 4]], [{ noDeposit: true }, []], [{ text: "sky 新宿区" }, [3]], [{ text: "%' OR 1" }, []],
    [{ dropsOnly: true }, []], [MY_FILTERS, [1]],
  ];
  for (const [filters, expected] of cases) expect(numbers(find(filters)), JSON.stringify(filters)).toEqual(expected);
  expect(find({ maxTotal: 160000 }).medianPerM2).toBe(4500);
  expect(find({ noDeposit: true })).toMatchObject({ matched: 0, medianPerM2: null, page: 1, pages: 1 });
});

test("cuts come first with their amounts, history merges equal prices and a refusal is reported", () => {
  writeRentalDays(environment.TRIZON_RENTAL_DB, [
    [rental(1, { price: "17万円" }), rental(2, { price: "19万円" }), rental(3)],
    [rental(1, { price: "17万円" }), rental(2, { price: "18万円" }), rental(3)],
    [rental(1, { price: "15万円" }), rental(2, { price: "18万円" }), rental(3)], "HTTP_403",
  ]);
  const result = find();
  expect(numbers(result)).toEqual([1, 2, 3]);
  expect(result.items[0]).toMatchObject({ total: 160000, cut: { kind: "confirmed", before: 180000, day: "2026-12-22" } });
  expect(result.items[0].cut!.percent).toBeCloseTo(11.11, 1);
  expect(result).toMatchObject({ completeRuns: 3, matched: 3, matchedCuts: 2, problem: { status: "halted", reason: "HTTP_403", day: "2026-12-23" } });
  expect(numbers(find({ sort: "recent", dropsOnly: true }))).toEqual([1, 2]);
  expect(priceHistory(rentalId(1), environment)).toEqual([{ from: "2026-12-20", to: "2026-12-21", total: 180000 }, { from: "2026-12-22", to: "2026-12-22", total: 160000 }]);
  expect(priceHistory("jnc_1' OR 1", environment)).toBeNull();
});

test("an active initial-cost cut says what fell", () => {
  writeRentalDays(environment.TRIZON_RENTAL_DB, [
    [rental(1), rental(2)],
    [rental(1, { deposit: parseYen("7.5万円") }), rental(2)],
  ]);
  const [first, second] = find().items;
  expect(first).toMatchObject({ initialCut: true, initialCutDetail: "보증금 150,000엔 → 75,000엔" });
  expect(second).toMatchObject({ initialCut: false, initialCutDetail: null });
});

test("pages hold 50 rows and a page past the end shows the last one", () => {
  writeRentalDays(environment.TRIZON_RENTAL_DB, [Array.from({ length: 120 }, (_, i) => rental(i + 1))]);
  expect([find({}, 1).items.length, find({}, 3).items.length, find({}, 9).page]).toEqual([50, 20, 3]);
});

test("missing, never completed, old and broken databases become fixed states", () => {
  const state = () => findRentals(EMPTY_FILTERS, 1, environment);
  expect(state()).toEqual({ state: "empty", problem: null });
  writeRentalDays(environment.TRIZON_RENTAL_DB, ["HTTP_403"]);
  expect(state()).toEqual({ state: "empty", problem: { status: "halted", reason: "HTTP_403", day: "2026-12-20" } });
  writeFileSync(environment.TRIZON_RENTAL_DB, "");
  expect(state()).toEqual({ state: "outdated" });
  writeFileSync(environment.TRIZON_RENTAL_DB, "not a database, private detail".repeat(50));
  expect(state()).toEqual({ state: "unavailable" });
});

test("only the local switch enables it, only for local same-origin requests", async () => {
  expect([{}, { TRIZON_RENTAL: "true" }, { TRIZON_RENTAL: "1", VERCEL: "1" }, { TRIZON_RENTAL: "1" }].map((e) => rentalEnabled(e))).toEqual([false, false, false, true]);
  const local = (headers: Record<string, string>) => isLocalRequest(new Headers(headers));
  expect(local({ host: "127.0.0.1:3100", "sec-fetch-site": "same-origin" })).toBe(true);
  for (const headers of [{}, { host: "evil.example" }, { host: "127.0.0.1.evil.example" }, { host: "192.168.0.2:3100" }, { host: "localhost:3100", "sec-fetch-site": "cross-site" }]) {
    expect(local(headers as Record<string, string>)).toBe(false);
  }
  const request = (path: string) => new Request(`http://127.0.0.1:3100/api/rental${path}`, { headers: { host: "127.0.0.1:3100" } });
  expect([GET(request("")).status, history.GET(request(`/history?id=${rentalId(1)}`)).status]).toEqual([404, 404]);
  vi.stubEnv("TRIZON_RENTAL", "1");
  vi.stubEnv("TRIZON_RENTAL_DB", environment.TRIZON_RENTAL_DB);
  expect(await GET(request("")).json()).toEqual({ state: "empty", problem: null });
  expect(GET(request("?sql=1")).status).toBe(400);
  writeRentalDays(environment.TRIZON_RENTAL_DB, [[rental(1)]]);
  expect((await GET(request("?maxTotal=160000")).json()).matched).toBe(1);
  expect(await history.GET(request(`/history?id=${rentalId(1)}`)).json()).toHaveLength(1);
});

test("history keeps a gap when a listing was absent, but not when only a collection failed", () => {
  const seen = [rental(1), rental(2)], gone = [rental(2)];
  writeRentalDays(environment.TRIZON_RENTAL_DB, [seen, gone, seen, "HTTP_403", seen]);
  expect(priceHistory(rentalId(1), environment)).toEqual([
    { from: "2026-12-20", to: "2026-12-20", total: 160000 }, { from: "2026-12-22", to: "2026-12-24", total: 160000 },
  ]);
});
