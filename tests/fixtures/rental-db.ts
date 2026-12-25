import { judgeCuts } from "../../scripts/rental/judge.ts";
import { openStore } from "../../scripts/rental/store.ts";
import type { RentalRow } from "../../scripts/rental/types.ts";
import { parseAccess, parseYen } from "../../scripts/rental/values.ts";

export const rentalId = (n: number) => `jnc_9${String(n).padStart(11, "0")}`;

/** Invented properties only. */
export function rental(n: number, overrides: Partial<RentalRow> & { price?: string } = {}): RentalRow {
  const { price = "15万円", ...rest } = overrides;
  return { id: rentalId(n), sourceIds: [], building: `합성맨션 ${n}`, address: "東京都新宿区合成町１", kind: "賃貸マンション", floor: "3階", layout: "1LDK", areaM2: 40,
    access: [parseAccess("合成線/合成駅 歩5分")], ageRaw: "築10年", storiesRaw: "5階建", rent: parseYen(price), fee: parseYen("10000円"),
    deposit: parseYen("15万円"), keyMoney: parseYen("-"), detailUrl: `https://example.invalid/${n}/`, ...rest };
}

export function writeRentalDays(path: string, days: (RentalRow[] | "HTTP_403")[]): void {
  const store = openStore(path);
  try {
    days.forEach((rows, i) => {
      const at = new Date(Date.UTC(2026, 11, 20 + i, 3)), runId = store.beginRun(at);
      const counts = { finishedAt: at, pagesFetched: 1, pagesExpected: 1, rowsSeen: rows.length };
      if (rows === "HTTP_403") store.failRun(runId, "halted", rows, counts);
      else store.commitRun(runId, rows, judgeCuts({ runId, history: store.loadHistory(), rows }), counts);
    });
  } finally { store.close(); }
}
