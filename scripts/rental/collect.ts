import { inCollectionScope } from "./conditions.ts";
import { HaltError, IncompleteError } from "./fetch.ts";
import type { PoliteClient } from "./fetch.ts";
import { judgeCuts } from "./judge.ts";
import { ListPageError, parseListPage } from "./list-parser.ts";
import type { ListPage } from "./list-parser.ts";
import type { CutKind, RentalStore } from "./store.ts";
import type { RentalRow } from "./types.ts";
import { monthlyTotal } from "./values.ts";

const MAX_PAGES = 120;

export interface CollectResult {
  outcome: "complete" | "incomplete" | "halted" | "already-halted" | "already-ran";
  reason: string | null;
  pages: number;
  lastPage: number | null;
  rows: number;
  duplicates: number;
  stored: number;
  /** Rows the search should have excluded; a non-zero count means a filter may not apply as expected. */
  outsideSearch: number;
  events: Record<CutKind, number>;
}

function readPage(html: string): ListPage {
  try {
    return parseListPage(html);
  } catch (error) {
    if (!(error instanceof ListPageError)) throw error;
    throw error.code === "NOT_A_LIST" ? new IncompleteError(error.code) : new HaltError(error.code);
  }
}

function outsideSearch(row: RentalRow): boolean {
  const total = monthlyTotal(row.rent, row.fee);
  return row.kind !== "賃貸マンション" || row.areaM2 < 30 || (total !== null && total > 210_000);
}

export async function collect({ store, client, now }: { store: RentalStore; client: PoliteClient; now: () => Date }): Promise<CollectResult> {
  const result: CollectResult = { outcome: "complete", reason: null, pages: 0, lastPage: null, rows: 0, duplicates: 0, stored: 0,
    outsideSearch: 0, events: { confirmed: 0, relisted: 0, "initial-cost": 0 } };
  // The caller holds the process lock, so a running record can only be a crashed run.
  for (const run of store.listRuns()) {
    if (run.status === "running") store.failRun(run.id, "incomplete", "INTERRUPTED", { ...run, finishedAt: now() });
  }
  const halt = store.getHalt();
  if (halt) return { ...result, outcome: "already-halted", reason: halt.reason };

  const runId = store.beginRun(now());
  const today = store.listRuns().at(-1)!.dayJst;
  const counts = () => ({ finishedAt: now(), pagesFetched: result.pages, pagesExpected: result.lastPage, rowsSeen: result.rows });
  if (store.lastRequestedDay() === today) {
    store.failRun(runId, "incomplete", "ALREADY_RAN", counts());
    return { ...result, outcome: "already-ran" };
  }

  try {
    store.markRequested(runId);
    await client.robots();
    const rows = new Map<string, RentalRow>();
    let firstLastPage = 0;
    for (let page = 1; page === 1 || page <= result.lastPage!; page += 1) {
      const list = readPage(await client.listPage(page));
      result.pages += 1;
      result.lastPage = list.lastPage;
      if (page === 1) firstLastPage = list.lastPage;
      if (list.currentPage !== page) throw new IncompleteError("PAGE_MISMATCH");
      if (list.problems.length) throw new IncompleteError("PARSE_PROBLEM");
      if (list.lastPage > MAX_PAGES) throw new IncompleteError("PAGE_LIMIT");
      if (Math.abs(list.lastPage - firstLastPage) > Math.max(2, firstLastPage * 0.1)) throw new IncompleteError("PAGE_COUNT_CHANGED");
      if (!list.rows.length) throw new IncompleteError(page === 1 ? "NO_ROWS" : "EMPTY_PAGE");
      for (const row of list.rows) {
        if (!row.address.startsWith("東京都新宿区")) throw new IncompleteError("OUT_OF_AREA");
        if (rows.has(row.id)) result.duplicates += 1;
        rows.set(row.id, row);
      }
      result.rows = rows.size;
    }

    const history = store.loadHistory();
    const known = new Set(history.map((entry) => entry.row.id));
    // Known listings stay observed after leaving the range, so they are not mistaken for disappeared ads.
    const stored = [...rows.values()].filter((row) => known.has(row.id) || inCollectionScope(row) !== "out");
    result.outsideSearch = [...rows.values()].filter(outsideSearch).length;
    store.commitRun(runId, stored, judgeCuts({ runId, history, rows: stored }), counts());
    result.stored = stored.length;
    for (const event of store.listEvents()) if (event.runId === runId) result.events[event.kind] += 1;
    return result;
  } catch (error) {
    const halted = error instanceof HaltError;
    const reason = halted || error instanceof IncompleteError ? error.reason : "UNEXPECTED";
    // Record the stop first: losing it would allow another request tomorrow.
    if (halted) store.setHalt(reason, now());
    store.failRun(runId, halted ? "halted" : "incomplete", reason, counts());
    return { ...result, outcome: halted ? "halted" : "incomplete", reason };
  }
}
