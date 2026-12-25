import type { CutEvent, ListingHistory } from "./store.ts";
import type { Money, RentalRow } from "./types.ts";
import { monthlyTotal, normalizeText } from "./values.ts";

type Identity = Pick<RentalRow, "building" | "address" | "floor" | "layout" | "areaM2">;

/** Exact identity after NFKC/whitespace normalization; similar names are never merged. */
export function identityKey(row: Identity): string {
  return JSON.stringify([row.building, row.address, row.floor, row.layout].map(normalizeText).concat(String(row.areaM2)));
}

const yenText = (yen: number | null) => yen === null ? "알 수 없음" : `${yen.toLocaleString("ko-KR")}엔`;
const fell = (before: Money, after: Money) => before.yen !== null && after.yen !== null && after.yen < before.yen;
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/** History excludes the current run and must come from complete runs only. */
export function judgeCuts({ runId, history, rows }: { runId: number; history: ListingHistory[]; rows: RentalRow[] }): CutEvent[] {
  const events: CutEvent[] = [];
  const known = new Map(history.map((entry) => [entry.row.id, entry]));
  const visible = new Set(rows.map((row) => row.id));

  // identity → periods each ID was visible. Overlapping periods mean several rooms, not one relisted room.
  const sightings = new Map<string, { id: string; from: number; to: number }[]>();
  const see = (key: string, id: string, from: number, to: number) => {
    const periods = sightings.get(key);
    if (periods) periods.push({ id, from, to });
    else sightings.set(key, [{ id, from, to }]);
  };
  for (const entry of history) for (const seen of entry.observations) see(identityKey(seen), seen.listingId, seen.runId, seen.toRun);
  for (const row of rows) see(identityKey(row), row.id, runId, runId);
  const shownTogether = (key: string) => {
    const periods = sightings.get(key)!;
    return periods.some((a, i) => periods.slice(i + 1).some((b) => a.id !== b.id && a.from <= b.to && b.from <= a.to));
  };

  const absent = new Map<string, ListingHistory[]>();
  for (const entry of history) {
    if (visible.has(entry.row.id)) continue;
    const key = identityKey(entry.row);
    const group = absent.get(key);
    if (group) group.push(entry);
    else absent.set(key, [entry]);
  }

  for (const row of rows) {
    const entry = known.get(row.id);
    const key = identityKey(row);
    const total = monthlyTotal(row.rent, row.fee);
    const last = entry?.observations.at(-1);

    if (last && identityKey(last) === key) {
      if (last.total !== null && total !== null && total < last.total) {
        events.push({ kind: "confirmed", runId, listingId: row.id, previousListingId: null, before: last.total, after: total,
          detail: `월 합계 ${yenText(last.total)} → ${yenText(total)}` });
      }
      const depositFell = fell(last.deposit, row.deposit), keyMoneyFell = fell(last.keyMoney, row.keyMoney);
      if (depositFell || keyMoneyFell) {
        events.push({ kind: "initial-cost", runId, listingId: row.id, previousListingId: null,
          before: monthlyTotal(last.deposit, last.keyMoney), after: monthlyTotal(row.deposit, row.keyMoney),
          detail: [depositFell && `보증금 ${yenText(last.deposit.yen)} → ${yenText(row.deposit.yen)}`,
            keyMoneyFell && `사례금 ${yenText(last.keyMoney.yen)} → ${yenText(row.keyMoney.yen)}`].filter(Boolean).join(", ") });
      }
    }

    const first = entry?.observations[0];
    const firstRun = entry?.firstSeenRun ?? runId;
    const firstTotal = first ? first.total : total;
    const floor = normalizeText(row.floor);
    if (!floor || floor === "-" || (first && identityKey(first) !== key)) continue;
    const previous = (absent.get(key) ?? []).filter((old) => old.lastSeenRun < firstRun)
      .sort((a, b) => b.lastSeenRun - a.lastSeenRun)[0];
    // The current run adds one more absence to the stored count.
    if (!previous || previous.missedRuns + 1 < 2) continue;
    const before = previous.observations.at(-1)!.total;
    if (shownTogether(key)) continue;
    // Repeated runs may return the same pair again; the store keeps it once.
    if (before !== null && firstTotal !== null && firstTotal < before) {
      events.push({ kind: "relisted", runId, listingId: row.id, previousListingId: previous.row.id, before, after: firstTotal,
        detail: `재등록 추정 월 합계 ${yenText(before)} → ${yenText(firstTotal)}` });
    }
  }
  return events.sort((a, b) => compare(a.listingId, b.listingId) || compare(a.kind, b.kind));
}
