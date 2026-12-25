import "server-only";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { SCHEMA_VERSION, searchText, type CollectionProblem, type PricePoint, type RentalFilters, type RentalItem, type RentalPage, type RentalResult, type Sort } from "../rental/contract";

const PAGE_SIZE = 50;

type Environment = Record<string, string | undefined>;

/** Only scripts/run-next.ts --rental sets this. Hosted environments refuse it even when set. */
export function rentalEnabled(environment: Environment = process.env): boolean {
  return environment.TRIZON_RENTAL === "1" && !environment.VERCEL;
}

/** Blocks other sites and rebound host names from reading the local data. */
export function isLocalRequest(headers: Headers): boolean {
  const host = headers.get("host") ?? "";
  const site = headers.get("sec-fetch-site");
  return /^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(host) && (site === null || site === "same-origin" || site === "none");
}

function open(environment: Environment): DatabaseSync | "empty" | "outdated" {
  const path = environment.TRIZON_RENTAL_DB || join(homedir(), "Library", "Application Support", "personal-rental", "rental.sqlite");
  if (!existsSync(path)) return "empty";
  const db = new DatabaseSync(path, { readOnly: true, timeout: 3000 });
  if (db.prepare("PRAGMA user_version").get()?.user_version === SCHEMA_VERSION) return db;
  db.close();
  return "outdated";
}

const ORDER: Record<Sort, string> = {
  cut: "cut_percent DESC NULLS LAST, total NULLS LAST",
  "cut-yen": "cut_before - total DESC NULLS LAST, total NULLS LAST",
  recent: "cut_day DESC NULLS LAST, cut_percent DESC NULLS LAST, total NULLS LAST",
  cheap: "total NULLS LAST",
  "per-m2": "total / area NULLS LAST",
  large: "area DESC",
  new: "first_day DESC, total NULLS LAST",
};

function where(filters: RentalFilters): { sql: string; values: SQLInputValue[] } {
  const parts = ["1"];
  const values: SQLInputValue[] = [];
  const add = (sql: string, ...items: SQLInputValue[]) => { parts.push(sql); values.push(...items); };
  const list = (column: string, items: readonly string[]) => {
    if (items.length) add(`${column} IN (${items.map(() => "?").join(", ")})`, ...items);
  };
  // Unknown values never satisfy a limit: NULL comparisons are not true.
  if (filters.dropsOnly) add("cut_kind IS NOT NULL");
  if (filters.minTotal !== null) add("total >= ?", filters.minTotal);
  if (filters.maxTotal !== null) add("total <= ?", filters.maxTotal);
  if (filters.minArea !== null) add("area >= ?", filters.minArea);
  if (filters.maxArea !== null) add("area <= ?", filters.maxArea);
  if (filters.maxWalk !== null) add("walk <= ?", filters.maxWalk);
  if (filters.maxAge !== null) add("age <= ?", filters.maxAge);
  if (filters.minFloor !== null) add("floor_number >= ?", filters.minFloor);
  if (filters.noDeposit) add("deposit = 0");
  if (filters.noKeyMoney) add("key_money = 0");
  list("layout_group", filters.layouts);
  list("kind", filters.kinds);
  for (const word of searchText(filters.text).split(" ")) if (word) add("instr(search, ?) > 0", word);
  return { sql: parts.join(" AND "), values };
}

type Row = Record<string, SQLInputValue>;
const number = (value: SQLInputValue) => value as number | null;

function toItem(row: Row, initialDetail: (id: string) => string | null): RentalItem {
  return {
    id: row.id as string, building: row.building as string, address: row.address as string, access: row.access as string,
    floor: row.floor as string, layout: row.layout as string, areaM2: row.area as number, ageYears: number(row.age),
    total: number(row.total), rent: number(row.rent), fee: number(row.fee), deposit: number(row.deposit), keyMoney: number(row.key_money),
    url: row.url as string, firstDay: row.first_day as string,
    cut: row.cut_kind === null ? null : {
      kind: row.cut_kind as "confirmed" | "relisted", before: row.cut_before as number, day: row.cut_day as string, percent: row.cut_percent as number,
    },
    initialCut: row.initial_cut === 1,
    initialCutDetail: row.initial_cut === 1 ? initialDetail(row.id as string) : null,
  };
}

/** Errors are reported as a fixed state; paths and SQL never leave the server. */
export function findRentals(filters: RentalFilters, page: number, environment: Environment = process.env): RentalResult {
  let db: DatabaseSync | undefined;
  try {
    const opened = open(environment);
    if (opened === "empty") return { state: "empty", problem: null };
    if (opened === "outdated") return { state: "outdated" };
    db = opened;
    // One read transaction, so a collection finishing in between cannot mix two days.
    db.exec("BEGIN");
    const runs = db.prepare("SELECT count(*) AS n, max(finished_at) AS at, max(id) AS id FROM runs WHERE status = 'complete'").get()!;
    const last = db.prepare("SELECT status, reason, day_jst AS day FROM runs WHERE coalesce(reason, '') <> 'ALREADY_RAN' ORDER BY id DESC LIMIT 1").get();
    const problem = !last || last.status === "complete" ? null : { ...last } as unknown as CollectionProblem;
    if (!runs.n) return { state: "empty", problem };
    const { sql, values } = where(filters);
    const count = db.prepare(`SELECT count(*) AS n, count(cut_kind) AS cuts, count(total) AS priced FROM current WHERE ${sql}`).get(...values)!;
    const priced = count.priced as number;
    const middle = priced ? db.prepare(`SELECT avg(price) AS price FROM (SELECT CAST(total AS REAL) / area AS price FROM current
      WHERE ${sql} AND total IS NOT NULL ORDER BY price LIMIT ? OFFSET ?)`).get(...values, 2 - priced % 2, Math.floor((priced - 1) / 2)) : null;
    const matched = count.n as number;
    const pages = Math.max(1, Math.ceil(matched / PAGE_SIZE));
    const current = Math.min(page, pages);
    const items = db.prepare(`SELECT * FROM current WHERE ${sql} ORDER BY ${ORDER[filters.sort]}, id LIMIT ? OFFSET ?`)
      .all(...values, PAGE_SIZE, (current - 1) * PAGE_SIZE) as Row[];
    // current.initial_cut already says the cut is still active; the newest event holds what fell.
    const initialEvent = db.prepare("SELECT detail FROM events WHERE kind = 'initial-cost' AND listing_id = ? ORDER BY id DESC LIMIT 1");
    return {
      state: "ready", collectedAt: runs.at as string, completeRuns: runs.n as number,
      problem,
      matched, matchedCuts: count.cuts as number, medianPerM2: middle ? Math.round(middle.price as number) : null,
      page: current, pages, items: items.map((item) => toItem(item, (id) => {
        const event = initialEvent.get(id);
        return typeof event?.detail === "string" ? event.detail : null;
      })),
    };
  } catch {
    return { state: "unavailable" };
  } finally { db?.close(); }
}

export function priceHistory(id: string, environment: Environment = process.env): PricePoint[] | null {
  if (!/^jnc_\d{12}$/.test(id)) return null;
  let db: DatabaseSync | undefined;
  try {
    const opened = open(environment);
    if (typeof opened === "string") return null;
    db = opened;
    const points: PricePoint[] = [];
    let lastRun: SQLInputValue = null;
    for (const row of db.prepare(`SELECT a.day_jst AS "from", b.day_jst AS "to", total, to_run,
        (SELECT max(id) FROM runs WHERE status = 'complete' AND id < run_id) AS previous FROM observations
        JOIN runs a ON a.id = run_id JOIN runs b ON b.id = to_run WHERE listing_id = ? ORDER BY run_id`).all(id)) {
      const last = points.at(-1);
      // Equal prices join only when no complete collection in between missed the listing.
      const joined = last && last.total === row.total && row.previous === lastRun;
      lastRun = row.to_run;
      if (joined) last.to = row.to as string;
      else points.push({ from: row.from as string, to: row.to as string, total: row.total as number | null });
    }
    return points;
  } catch {
    return null;
  } finally { db?.close(); }
}
