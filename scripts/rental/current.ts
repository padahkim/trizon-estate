import type { DatabaseSync } from "node:sqlite";
import { kindOf, layoutGroup, searchText } from "../../src/lib/rental/contract.ts";
import { nearestWalkMinutes } from "./conditions.ts";
import { identityKey } from "./judge.ts";
import type { RentalRow } from "./types.ts";
import { monthlyTotal, normalizeText } from "./values.ts";

/** One flat row per listing in the newest complete run, read by the local screen. */
export const CURRENT_SCHEMA = `CREATE TABLE current (
    id TEXT PRIMARY KEY REFERENCES listings(id),
    building TEXT NOT NULL, address TEXT NOT NULL, access TEXT NOT NULL, search TEXT NOT NULL,
    kind TEXT NOT NULL, floor TEXT NOT NULL, floor_number INTEGER, layout TEXT NOT NULL, layout_group TEXT,
    area REAL NOT NULL, age INTEGER, walk INTEGER,
    total INTEGER, rent INTEGER, fee INTEGER, deposit INTEGER, key_money INTEGER,
    url TEXT NOT NULL, first_day TEXT NOT NULL,
    cut_kind TEXT, cut_before INTEGER, cut_day TEXT, cut_percent REAL,
    initial_cut INTEGER NOT NULL
  ) STRICT;`;

export function floorNumber(floor: string): number | null {
  const match = /^(?:(B|地下) ?)?(\d+)/.exec(normalizeText(floor));
  return match ? Number(match[2]) * (match[1] ? -1 : 1) : null;
}

export function ageYears(raw: string): number | null {
  const text = normalizeText(raw);
  if (text === "新築") return 0;
  const match = /^築(\d+)年/.exec(text);
  return match ? Number(match[1]) : null;
}

export function rebuildCurrent(db: DatabaseSync, runId: number): void {
  interface Event { run: number; kind: string; before: number | null; after: number | null; day: string }
  const latest = (condition: string) => new Map<string, Event>(db.prepare(`SELECT listing_id, run_id, kind, before_yen, after_yen, day_jst
      FROM events JOIN runs ON runs.id = run_id WHERE ${condition} ORDER BY events.id`).all().map((e) => [e.listing_id as string,
    { run: e.run_id as number, kind: e.kind as string, before: e.before_yen as number | null, after: e.after_yen as number | null, day: e.day_jst as string }]));
  const prices = latest("kind <> 'initial-cost'"), initialCosts = latest("kind = 'initial-cost'");
  const since = db.prepare("SELECT row_json FROM observations WHERE listing_id = ? AND to_run >= ?");
  // An ID can be reused for another room; an older cut says nothing about the new one.
  const sameRoom = (row: RentalRow, event: Event) => since.all(row.id, event.run)
    .every((seen) => identityKey(JSON.parse(seen.row_json as string)) === identityKey(row));
  const seenAt = db.prepare("SELECT row_json FROM observations WHERE listing_id = ? AND run_id <= ? ORDER BY run_id DESC LIMIT 2");
  // Without a combined total, follow the deposit or key money that fell. An event always starts a new observation.
  const stillLower = (row: RentalRow, event: Event) => {
    const [after, before] = seenAt.all(row.id, event.run).map((seen) => JSON.parse(seen.row_json as string) as RentalRow);
    return (["deposit", "keyMoney"] as const).some((cost) => {
      const was = before?.[cost].yen ?? null, fell = after[cost].yen, now = row[cost].yen;
      return was !== null && fell !== null && now !== null && fell < was && now <= fell;
    });
  };
  const rows = db.prepare(`SELECT row_json, day_jst FROM observations JOIN listings ON listings.id = listing_id
    JOIN runs ON runs.id = first_seen_run WHERE to_run = ?`).all(runId);
  db.exec("DELETE FROM current");
  const insert = db.prepare(`INSERT INTO current VALUES (${Array(25).fill("?").join(", ")})`);
  for (const { row_json, day_jst } of rows) {
    const row = JSON.parse(row_json as string) as RentalRow;
    const total = monthlyTotal(row.rent, row.fee);
    const access = row.access.map((item) => normalizeText(item.raw)).filter(Boolean).join(" · ");
    // A price that went back up is no longer a cut.
    const active = (event: Event | undefined, now: number | null) =>
      event && (event.after === null ? stillLower(row, event) : now !== null && now <= event.after) && sameRoom(row, event) ? event : null;
    const cut = total === null ? null : active(prices.get(row.id), total);
    const initial = active(initialCosts.get(row.id), monthlyTotal(row.deposit, row.keyMoney));
    insert.run(row.id, row.building, row.address, access, searchText(`${row.building} ${row.address} ${access}`),
      kindOf(row.kind), row.floor, floorNumber(row.floor), row.layout, layoutGroup(row.layout),
      row.areaM2, ageYears(row.ageRaw), nearestWalkMinutes(row),
      total, row.rent.yen, row.fee.yen, row.deposit.yen, row.keyMoney.yen,
      row.detailUrl, day_jst, cut?.kind ?? null, cut?.before ?? null, cut?.day ?? null,
      cut ? (cut.before! - total!) / cut.before! * 100 : null, initial ? 1 : 0);
  }
}
