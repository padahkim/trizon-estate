import { closeSync, lstatSync, mkdirSync, openSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Money, RentalRow } from "./types.ts";
import { monthlyTotal } from "./values.ts";

export type RunStatus = "running" | "complete" | "incomplete" | "halted";
export interface RunRecord {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  dayJst: string;
  status: RunStatus;
  pagesFetched: number;
  pagesExpected: number | null;
  rowsSeen: number;
  reason: string | null;
}

export interface RunCounts {
  finishedAt: Date;
  pagesFetched: number;
  pagesExpected: number | null;
  rowsSeen: number;
}

// Each observation preserves the identity and conditions at the time of collection.
export interface Observation extends Omit<RentalRow, "id"> {
  runId: number;
  listingId: string;
  total: number | null;
}

export interface ListingHistory {
  row: RentalRow;
  firstSeenRun: number;
  lastSeenRun: number;
  missedRuns: number;
  observations: Observation[];
}

export type CutKind = "confirmed" | "relisted" | "initial-cost";
export interface CutEvent {
  kind: CutKind;
  runId: number;
  listingId: string;
  previousListingId: string | null;
  before: number | null;
  after: number | null;
  detail: string;
}

export interface HaltRecord {
  reason: string;
  at: string;
}

const schema = `
  CREATE TABLE runs (
    id INTEGER PRIMARY KEY,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    day_jst TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running', 'complete', 'incomplete', 'halted')),
    requested INTEGER NOT NULL DEFAULT 0 CHECK (requested IN (0, 1)),
    pages_fetched INTEGER NOT NULL DEFAULT 0 CHECK (pages_fetched >= 0),
    pages_expected INTEGER CHECK (pages_expected >= 0),
    rows_seen INTEGER NOT NULL DEFAULT 0 CHECK (rows_seen >= 0),
    reason TEXT
  ) STRICT;
  CREATE TABLE listings (
    id TEXT PRIMARY KEY,
    first_seen_run INTEGER NOT NULL REFERENCES runs(id),
    last_seen_run INTEGER NOT NULL REFERENCES runs(id),
    missed_runs INTEGER NOT NULL DEFAULT 0 CHECK (missed_runs >= 0)
  ) STRICT;
  CREATE TABLE observations (
    listing_id TEXT NOT NULL REFERENCES listings(id),
    run_id INTEGER NOT NULL REFERENCES runs(id),
    row_json TEXT NOT NULL CHECK (json_valid(row_json)),
    total INTEGER,
    PRIMARY KEY (listing_id, run_id)
  ) STRICT;
  CREATE TABLE events (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('confirmed', 'relisted', 'initial-cost')),
    run_id INTEGER NOT NULL,
    listing_id TEXT NOT NULL,
    previous_listing_id TEXT REFERENCES listings(id),
    before_yen INTEGER,
    after_yen INTEGER,
    detail TEXT NOT NULL,
    FOREIGN KEY (listing_id, run_id) REFERENCES observations(listing_id, run_id)
  ) STRICT;
  CREATE UNIQUE INDEX events_by_run ON events(kind, listing_id, coalesce(previous_listing_id, ''), run_id);
  CREATE UNIQUE INDEX relisted_pairs ON events(kind, listing_id, coalesce(previous_listing_id, '')) WHERE kind = 'relisted';
  CREATE TABLE halt (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    reason TEXT,
    at TEXT NOT NULL
  ) STRICT;
  PRAGMA user_version = 1;
`;

export function defaultDatabasePath(home: string): string {
  return join(home, "Library", "Application Support", "personal-rental", "rental.sqlite");
}

// Resolve existing links even when the database and some parent folders do not exist yet.
function resolveLocation(path: string): string {
  try {
    lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return join(resolveLocation(dirname(path)), basename(path));
  }
  return realpathSync(path);
}

function databaseLocation(path: string, readOnly: boolean): string {
  if (path === ":memory:") return path;
  if (!isAbsolute(path)) throw new Error("Database path must be absolute");
  const location = resolveLocation(resolve(path));
  const root = realpathSync(resolve(import.meta.dirname, "../.."));
  const fromRoot = relative(root, location);
  if (fromRoot === "" || (!isAbsolute(fromRoot) && fromRoot !== ".." && !fromRoot.startsWith(`..${sep}`))) {
    throw new Error("Database must be outside the repository");
  }
  if (!readOnly) {
    mkdirSync(dirname(location), { recursive: true, mode: 0o700 });
    try {
      closeSync(openSync(location, "wx", 0o600));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  return location;
}

function transaction(db: DatabaseSync, work: () => void): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    work();
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function moneySnapshot({ raw, yen }: Money): Money {
  return { raw, yen };
}

// Serialize only the collection contract, even if a caller supplies extra properties.
function rowSnapshot(row: RentalRow): string {
  return JSON.stringify({
    id: row.id, sourceIds: row.sourceIds, building: row.building, address: row.address,
    kind: row.kind, floor: row.floor, layout: row.layout, areaM2: row.areaM2,
    access: row.access.map(({ raw, line, station, walkMinutes }) => ({ raw, line, station, walkMinutes })),
    ageRaw: row.ageRaw, storiesRaw: row.storiesRaw,
    rent: moneySnapshot(row.rent), fee: moneySnapshot(row.fee),
    deposit: moneySnapshot(row.deposit), keyMoney: moneySnapshot(row.keyMoney), detailUrl: row.detailUrl,
  } satisfies RentalRow);
}

export class RentalStore {
  #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  beginRun(now: Date): number {
    const startedAt = now.toISOString();
    const dayJst = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(now);
    const result = this.#db.prepare("INSERT INTO runs(started_at, day_jst, status) VALUES (?, ?, 'running')").run(startedAt, dayJst);
    return Number(result.lastInsertRowid);
  }

  markRequested(runId: number): void {
    const result = this.#db.prepare("UPDATE runs SET requested = 1 WHERE id = ? AND status = 'running'").run(runId);
    if (result.changes !== 1) throw new Error("Run is not running");
  }

  lastRequestedDay(): string | null {
    return this.#db.prepare("SELECT max(day_jst) AS day FROM runs WHERE requested = 1").get()?.day as string | null;
  }

  #finishRun(runId: number, status: Exclude<RunStatus, "running">, reason: string | null, counts: RunCounts): void {
    const result = this.#db.prepare(`UPDATE runs SET status = ?, reason = ?, finished_at = ?, pages_fetched = ?,
      pages_expected = ?, rows_seen = ? WHERE id = ? AND status = 'running'`)
      .run(status, reason, counts.finishedAt.toISOString(), counts.pagesFetched, counts.pagesExpected, counts.rowsSeen, runId);
    if (result.changes !== 1) throw new Error("Run is not running");
  }

  failRun(runId: number, status: "incomplete" | "halted", reason: string, counts: RunCounts): void {
    this.#finishRun(runId, status, reason, counts);
  }

  loadHistory(): ListingHistory[] {
    const records = this.#db.prepare(`SELECT listings.id, first_seen_run, last_seen_run, missed_runs, run_id, row_json, total
      FROM listings JOIN observations ON observations.listing_id = listings.id ORDER BY listings.id, run_id`).all();
    const histories = new Map<string, ListingHistory>();
    for (const record of records) {
      const row = JSON.parse(record.row_json as string) as RentalRow;
      const { id, ...fields } = row;
      let history = histories.get(id);
      if (!history) {
        history = { row, firstSeenRun: record.first_seen_run as number, lastSeenRun: record.last_seen_run as number,
          missedRuns: record.missed_runs as number, observations: [] };
        histories.set(id, history);
      }
      history.row = row;
      history.observations.push({ ...fields, listingId: id, runId: record.run_id as number, total: record.total as number | null });
    }
    return [...histories.values()];
  }

  commitRun(runId: number, rows: readonly RentalRow[], events: readonly CutEvent[], counts: RunCounts): void {
    transaction(this.#db, () => {
      this.#finishRun(runId, "complete", null, counts);
      this.#db.exec("UPDATE listings SET missed_runs = missed_runs + 1");
      const upsert = this.#db.prepare(`INSERT INTO listings(id, first_seen_run, last_seen_run) VALUES (?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET last_seen_run = excluded.last_seen_run, missed_runs = 0`);
      const observe = this.#db.prepare("INSERT INTO observations(listing_id, run_id, row_json, total) VALUES (?, ?, ?, ?)");
      for (const row of rows) {
        upsert.run(row.id, runId, runId);
        observe.run(row.id, runId, rowSnapshot(row), monthlyTotal(row.rent, row.fee));
      }
      const insertEvent = this.#db.prepare(`INSERT INTO events(kind, run_id, listing_id, previous_listing_id, before_yen, after_yen, detail)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`);
      for (const event of events) {
        if (event.runId !== runId) throw new Error("Event belongs to a different run");
        insertEvent.run(event.kind, runId, event.listingId, event.previousListingId, event.before, event.after, event.detail);
      }
    });
  }

  getHalt(): HaltRecord | null {
    const record = this.#db.prepare("SELECT reason, at FROM halt WHERE id = 1 AND reason IS NOT NULL").get();
    return record ? { reason: record.reason as string, at: record.at as string } : null;
  }

  setHalt(reason: string, at: Date): void {
    this.#db.prepare(`INSERT INTO halt(id, reason, at) VALUES (1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET reason = excluded.reason, at = excluded.at`).run(reason, at.toISOString());
  }

  clearHalt(at: Date): void {
    this.#db.prepare("UPDATE halt SET reason = NULL, at = ? WHERE id = 1").run(at.toISOString());
  }

  listRuns(): RunRecord[] {
    return this.#db.prepare(`SELECT id, started_at AS startedAt, finished_at AS finishedAt, day_jst AS dayJst,
      status, pages_fetched AS pagesFetched, pages_expected AS pagesExpected, rows_seen AS rowsSeen, reason
      FROM runs ORDER BY id`).all().map((record) => ({ ...record }) as unknown as RunRecord);
  }

  listEvents(): CutEvent[] {
    return this.#db.prepare(`SELECT kind, run_id AS runId, listing_id AS listingId, previous_listing_id AS previousListingId,
      before_yen AS before, after_yen AS after, detail FROM events ORDER BY id`).all()
      .map((record) => ({ ...record }) as unknown as CutEvent);
  }

  close(): void {
    this.#db.close();
  }
}

export function openStore(path: string, options?: { readOnly?: boolean }): RentalStore {
  const readOnly = options?.readOnly ?? false;
  const db = new DatabaseSync(databaseLocation(path, readOnly), { readOnly, enableForeignKeyConstraints: true });
  try {
    const version = db.prepare("PRAGMA user_version").get()?.user_version;
    if (version === 0 && !readOnly && !db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()) {
      transaction(db, () => db.exec(schema));
    } else if (version !== 1) {
      throw new Error("Unsupported database schema version");
    }
    return new RentalStore(db);
  } catch (error) {
    db.close();
    throw error;
  }
}
