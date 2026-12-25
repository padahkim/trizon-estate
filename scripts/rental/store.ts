import { closeSync, lstatSync, mkdirSync, openSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_VERSION } from "../../src/lib/rental/contract.ts";
import { CURRENT_SCHEMA, rebuildCurrent } from "./current.ts";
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

// Unchanged listings extend one observation instead of adding a copy per day.
export interface Observation extends Omit<RentalRow, "id"> {
  /** First and last complete run of an unbroken, unchanged period. */
  runId: number;
  toRun: number;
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
  CREATE TABLE halt (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    reason TEXT,
    at TEXT NOT NULL
  ) STRICT;
`;

// Advertisers change far more often than the room, so they have their own periods over the same runs.
const advertiserSchema = `CREATE TABLE advertisers (
    listing_id TEXT NOT NULL REFERENCES listings(id),
    run_id INTEGER NOT NULL REFERENCES runs(id),
    to_run INTEGER NOT NULL REFERENCES runs(id),
    source_ids TEXT NOT NULL CHECK (json_valid(source_ids)),
    PRIMARY KEY (listing_id, run_id)
  ) STRICT;`;

const observationSchema = `
  CREATE TABLE observations (
    listing_id TEXT NOT NULL REFERENCES listings(id),
    run_id INTEGER NOT NULL REFERENCES runs(id),
    to_run INTEGER NOT NULL REFERENCES runs(id),
    row_json TEXT NOT NULL CHECK (json_valid(row_json)),
    total INTEGER,
    PRIMARY KEY (listing_id, run_id)
  ) STRICT;
  ${advertiserSchema}
  CREATE TABLE events (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('confirmed', 'relisted', 'initial-cost')),
    run_id INTEGER NOT NULL REFERENCES runs(id),
    listing_id TEXT NOT NULL REFERENCES listings(id),
    previous_listing_id TEXT REFERENCES listings(id),
    before_yen INTEGER,
    after_yen INTEGER,
    detail TEXT NOT NULL
  ) STRICT;
  CREATE UNIQUE INDEX events_by_run ON events(kind, listing_id, coalesce(previous_listing_id, ''), run_id);
  CREATE UNIQUE INDEX relisted_pairs ON events(kind, listing_id, coalesce(previous_listing_id, '')) WHERE kind = 'relisted';
  ${CURRENT_SCHEMA}
  PRAGMA user_version = ${SCHEMA_VERSION};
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

/** Advertiser IDs change without any change to the room or its price. */
function sameTerms(a: string, b: string): boolean {
  const terms = (json: string) => JSON.stringify({ ...JSON.parse(json), sourceIds: null });
  return a === b || terms(a) === terms(b);
}

const advertisers = (row: Pick<RentalRow, "sourceIds">) => JSON.stringify([...row.sourceIds].sort());

/** Version 2 kept only the newest advertisers of each observation, so that is all it can carry over. */
function migrateFromV2(db: DatabaseSync): void {
  db.exec(advertiserSchema);
  const insert = db.prepare("INSERT INTO advertisers VALUES (?, ?, ?, ?)");
  for (const row of db.prepare("SELECT listing_id, run_id, to_run, row_json FROM observations").all()) {
    insert.run(row.listing_id, row.run_id, row.to_run, advertisers(JSON.parse(row.row_json as string)));
  }
  finishMigration(db);
}

function finishMigration(db: DatabaseSync): void {
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  const last = db.prepare("SELECT max(id) AS id FROM runs WHERE status = 'complete'").get()?.id as number | null;
  if (last !== null) rebuildCurrent(db, last);
}

/** Version 1 kept one full copy per run. Merge copies that did not change. */
function migrateFromV1(db: DatabaseSync): void {
  const rows = db.prepare("SELECT listing_id, run_id, row_json, total FROM observations ORDER BY listing_id, run_id").all();
  const events = db.prepare("SELECT kind, run_id, listing_id, previous_listing_id, before_yen, after_yen, detail FROM events ORDER BY id").all();
  const complete = db.prepare("SELECT id FROM runs WHERE status = 'complete' ORDER BY id").all().map((run) => run.id as number);
  const before = new Map(complete.map((id, i) => [id, complete[i - 1]]));
  db.exec(`DROP TABLE events; DROP TABLE observations; ${observationSchema}`);
  const insert = db.prepare("INSERT INTO observations(listing_id, run_id, to_run, row_json, total) VALUES (?, ?, ?, ?, ?)");
  let open: { id: string; from: number; to: number; json: string; total: number | null } | null = null;
  const flush = () => { if (open) insert.run(open.id, open.from, open.to, open.json, open.total); };
  for (const row of rows) {
    const id = row.listing_id as string, run = row.run_id as number, json = row.row_json as string;
    if (open && open.id === id && open.to === before.get(run) && sameTerms(open.json, json)) {
      open.to = run;
      open.json = json;
    } else {
      flush();
      open = { id, from: run, to: run, json, total: row.total as number | null };
    }
  }
  flush();
  const insertAds = db.prepare("INSERT INTO advertisers VALUES (?, ?, ?, ?)");
  let ads: { id: string; from: number; to: number; ids: string } | null = null;
  const flushAds = () => { if (ads) insertAds.run(ads.id, ads.from, ads.to, ads.ids); };
  for (const row of rows) {
    const id = row.listing_id as string, run = row.run_id as number, ids = advertisers(JSON.parse(row.row_json as string));
    if (ads && ads.id === id && ads.to === before.get(run) && ads.ids === ids) ads.to = run;
    else {
      flushAds();
      ads = { id, from: run, to: run, ids };
    }
  }
  flushAds();
  const addEvent = db.prepare(`INSERT INTO events(kind, run_id, listing_id, previous_listing_id, before_yen, after_yen, detail) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  for (const e of events) addEvent.run(e.kind, e.run_id, e.listing_id, e.previous_listing_id, e.before_yen, e.after_yen, e.detail);
  finishMigration(db);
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
    // Split each observation where its advertisers changed; both tables cover exactly the same runs.
    const records = this.#db.prepare(`SELECT listings.id, first_seen_run, last_seen_run, missed_runs, max(o.run_id, a.run_id) AS run_id,
      min(o.to_run, a.to_run) AS to_run, row_json, source_ids, total
      FROM listings JOIN observations o ON o.listing_id = listings.id
      JOIN advertisers a ON a.listing_id = o.listing_id AND a.run_id <= o.to_run AND o.run_id <= a.to_run
      ORDER BY listings.id, 5`).all();
    const histories = new Map<string, ListingHistory>();
    for (const record of records) {
      const row = { ...JSON.parse(record.row_json as string) as RentalRow, sourceIds: JSON.parse(record.source_ids as string) as string[] };
      const { id, ...fields } = row;
      let history = histories.get(id);
      if (!history) {
        history = { row, firstSeenRun: record.first_seen_run as number, lastSeenRun: record.last_seen_run as number,
          missedRuns: record.missed_runs as number, observations: [] };
        histories.set(id, history);
      }
      history.row = row;
      history.observations.push({ ...fields, listingId: id, runId: record.run_id as number, toRun: record.to_run as number, total: record.total as number | null });
    }
    return [...histories.values()];
  }

  commitRun(runId: number, rows: readonly RentalRow[], events: readonly CutEvent[], counts: RunCounts): void {
    transaction(this.#db, () => {
      const previous = this.#db.prepare("SELECT max(id) AS id FROM runs WHERE status = 'complete'").get()?.id as number | null;
      this.#finishRun(runId, "complete", null, counts);
      this.#db.exec("UPDATE listings SET missed_runs = missed_runs + 1");
      const upsert = this.#db.prepare(`INSERT INTO listings(id, first_seen_run, last_seen_run) VALUES (?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET last_seen_run = excluded.last_seen_run, missed_runs = 0`);
      const latest = this.#db.prepare("SELECT run_id, row_json FROM observations WHERE listing_id = ? AND to_run = ?");
      const extend = this.#db.prepare("UPDATE observations SET to_run = ?, row_json = ? WHERE listing_id = ? AND run_id = ?");
      const observe = this.#db.prepare("INSERT INTO observations(listing_id, run_id, to_run, row_json, total) VALUES (?, ?, ?, ?, ?)");
      const latestAds = this.#db.prepare("SELECT run_id, source_ids FROM advertisers WHERE listing_id = ? AND to_run = ?");
      const extendAds = this.#db.prepare("UPDATE advertisers SET to_run = ? WHERE listing_id = ? AND run_id = ?");
      const observeAds = this.#db.prepare("INSERT INTO advertisers VALUES (?, ?, ?, ?)");
      for (const row of rows) {
        upsert.run(row.id, runId, runId);
        const ids = advertisers(row);
        const ads = previous === null ? undefined : latestAds.get(row.id, previous);
        if (ads?.source_ids === ids) extendAds.run(runId, row.id, ads.run_id);
        else observeAds.run(row.id, runId, runId, ids);
        const snapshot = rowSnapshot(row);
        const last = previous === null ? undefined : latest.get(row.id, previous);
        if (last && sameTerms(last.row_json as string, snapshot)) extend.run(runId, snapshot, row.id, last.run_id);
        else observe.run(row.id, runId, runId, snapshot, monthlyTotal(row.rent, row.fee));
      }
      const insertEvent = this.#db.prepare(`INSERT INTO events(kind, run_id, listing_id, previous_listing_id, before_yen, after_yen, detail)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`);
      for (const event of events) {
        if (event.runId !== runId) throw new Error("Event belongs to a different run");
        insertEvent.run(event.kind, runId, event.listingId, event.previousListingId, event.before, event.after, event.detail);
      }
      rebuildCurrent(this.#db, runId);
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
  const db = new DatabaseSync(databaseLocation(path, readOnly), { readOnly, enableForeignKeyConstraints: true, timeout: 5000 });
  try {
    const version = db.prepare("PRAGMA user_version").get()?.user_version;
    if (version === 0 && !readOnly && !db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()) {
      transaction(db, () => db.exec(schema + observationSchema));
    } else if (version === 1 && !readOnly) {
      transaction(db, () => migrateFromV1(db));
    } else if (version === 2 && !readOnly) {
      transaction(db, () => migrateFromV2(db));
    } else if (version !== SCHEMA_VERSION) {
      throw new Error("Unsupported database schema version");
    }
    return new RentalStore(db);
  } catch (error) {
    db.close();
    throw error;
  }
}
