import type { Quarter } from "../../types/market";

export function isQuarter(value: unknown): value is Quarter {
  return typeof value === "string" && /^[0-9]{4}-Q[1-4]$/.test(value) && Number(value.slice(0, 4)) >= 1;
}

function quarterNumber(quarter: Quarter): number {
  if (!isQuarter(quarter)) throw new TypeError("Invalid quarter");
  return (Number(quarter.slice(0, 4)) - 1) * 4 + Number(quarter.at(-1)) - 1;
}

/** Inclusive ascending quarters. Integer arithmetic avoids time zone/year rollover. */
export function quartersEndingAt(referenceQuarter: Quarter, count = 20): Quarter[] {
  const last = quarterNumber(referenceQuarter);
  if (!Number.isSafeInteger(count) || count < 1 || count > last + 1) {
    throw new TypeError("Invalid quarter count");
  }
  return Array.from({ length: count }, (_, index) => {
    const value = last - count + 1 + index;
    const year = String(Math.floor(value / 4) + 1).padStart(4, "0");
    return `${year}-Q${value % 4 + 1}` as Quarter;
  });
}

/** Calendar date only (YYYY-MM-DD), with no implicit browser time zone. */
export function quarterStartDate(quarter: Quarter): string {
  quarterNumber(quarter);
  const month = String((Number(quarter.at(-1)) - 1) * 3 + 1).padStart(2, "0");
  return `${quarter.slice(0, 4)}-${month}-01`;
}
