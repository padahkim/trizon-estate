import type { RentalRow } from "./types.ts";
import { monthlyTotal } from "./values.ts";

const desiredLayouts = new Set(["1K", "1DK", "1LDK", "1SK", "1SDK", "1SLDK"]);

export function inCollectionScope(row: RentalRow): "in" | "out" | "unknown" {
  if (row.kind !== "賃貸マンション" || !Number.isFinite(row.areaM2) || row.areaM2 < 31.5) return "out";
  if (!desiredLayouts.has(row.layout) && row.layout !== "ワンルーム") return "out";

  const total = monthlyTotal(row.rent, row.fee);
  if (total === null) return "unknown";
  return total <= 207000 ? "in" : "out";
}

export function nearestWalkMinutes(row: RentalRow): number | null {
  let nearest: number | null = null;
  for (const { walkMinutes } of row.access) {
    if (walkMinutes !== null && (nearest === null || walkMinutes < nearest)) {
      nearest = walkMinutes;
    }
  }
  return nearest;
}

export function matchesDesired(row: RentalRow, options?: { includeStudio?: boolean }): boolean {
  if (row.kind !== "賃貸マンション" || !Number.isFinite(row.areaM2) || row.areaM2 < 35) return false;
  if (!desiredLayouts.has(row.layout) && !(options?.includeStudio && row.layout === "ワンルーム")) return false;

  const total = monthlyTotal(row.rent, row.fee);
  const walk = nearestWalkMinutes(row);
  return total !== null && total <= 180000 && walk !== null && walk <= 10;
}
