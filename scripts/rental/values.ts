import type { Money, StationAccess } from "./types.ts";

// C0/C1 controls and bidirectional overrides from remote text could alter terminal output.
const unsafeCharacters = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;

export function normalizeText(raw: string): string {
  return raw.normalize("NFKC").replace(/\s+/g, " ").replace(unsafeCharacters, "").trim();
}

export function parseYen(raw: string): Money {
  const text = normalizeText(raw);
  if (text === "-") return { raw, yen: 0 };

  const match = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d+))? ?(万円|円)$/.exec(text);
  if (!match) return { raw, yen: null };

  const whole = match[1].replace(/,/g, "");
  const fraction = (match[2] ?? "").replace(/0+$/, "");
  const decimalPlaces = match[3] === "万円" ? 4 : 0;
  if (fraction.length > decimalPlaces) return { raw, yen: null };

  // Convert via decimal digits so the result never depends on floating-point multiplication.
  const yen = Number(whole + fraction.padEnd(decimalPlaces, "0"));
  return { raw, yen: Number.isSafeInteger(yen) ? yen : null };
}

export function parseArea(raw: string): number | null {
  const match = /^((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?) ?m ?2$/.exec(normalizeText(raw));
  if (!match) return null;
  const area = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(area) && area > 0 ? area : null;
}

export function parseAccess(raw: string): StationAccess {
  const text = normalizeText(raw);
  const match = /^([^/]+)\/\s*([^/]+駅)\s*(.*)$/.exec(text);
  if (!match) return { raw, line: null, station: null, walkMinutes: null };

  const line = match[1].trim() || null;
  const station = match[2].trim();
  const walk = text.includes("バス") ? null : /^徒?歩 ?(\d+) ?分$/.exec(match[3]);
  const minutes = walk ? Number(walk[1]) : null;
  return { raw, line, station, walkMinutes: minutes !== null && Number.isSafeInteger(minutes) ? minutes : null };
}

export function monthlyTotal(rent: Money, fee: Money): number | null {
  if (rent.yen === null || fee.yen === null) return null;
  const total = rent.yen + fee.yen;
  return Number.isSafeInteger(total) ? total : null;
}
