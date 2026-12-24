import type { DatabaseSync } from "node:sqlite";
import { kindOf, layoutGroup, searchText } from "../../src/lib/rental/contract.ts";
import { nearestWalkMinutes } from "./conditions.ts";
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
  const events = new Map<string, { kind: string; before: number; after: number; day: string }>();
  for (const e of db.prepare(`SELECT listing_id, kind, before_yen, after_yen, day_jst FROM events JOIN runs ON runs.id = run_id
      WHERE kind <> 'initial-cost' ORDER BY events.id`).all()) {
    events.set(e.listing_id as string, { kind: e.kind as string, before: e.before_yen as number, after: e.after_yen as number, day: e.day_jst as string });
  }
  const initial = new Set(db.prepare("SELECT DISTINCT listing_id FROM events WHERE kind = 'initial-cost'").all().map((e) => e.listing_id));
  const rows = db.prepare(`SELECT row_json, day_jst FROM observations JOIN listings ON listings.id = listing_id
    JOIN runs ON runs.id = first_seen_run WHERE to_run = ?`).all(runId);
  db.exec("DELETE FROM current");
  const insert = db.prepare(`INSERT INTO current VALUES (${Array(25).fill("?").join(", ")})`);
  for (const { row_json, day_jst } of rows) {
    const row = JSON.parse(row_json as string) as RentalRow;
    const total = monthlyTotal(row.rent, row.fee);
    const access = row.access.map((item) => normalizeText(item.raw)).filter(Boolean).join(" · ");
    const event = events.get(row.id);
    // A price that went back up is no longer a cut.
    const cut = event && total !== null && total <= event.after ? event : null;
    insert.run(row.id, row.building, row.address, access, searchText(`${row.building} ${row.address} ${access}`),
      kindOf(row.kind), row.floor, floorNumber(row.floor), row.layout, layoutGroup(row.layout),
      row.areaM2, ageYears(row.ageRaw), nearestWalkMinutes(row),
      total, row.rent.yen, row.fee.yen, row.deposit.yen, row.keyMoney.yen,
      row.detailUrl, day_jst, cut?.kind ?? null, cut?.before ?? null, cut?.day ?? null,
      cut ? (cut.before - total!) / cut.before * 100 : null, initial.has(row.id) ? 1 : 0);
  }
}
