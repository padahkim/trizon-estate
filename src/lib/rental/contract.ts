/** Shared by the local collector and the local-only screen. No I/O here. */
export const SCHEMA_VERSION = 3;

export const LAYOUT_GROUPS = ["1R", "1K", "1DK", "1LDK", "2K", "2LDK", "3+"] as const;
export type LayoutGroup = (typeof LAYOUT_GROUPS)[number];
export const LAYOUT_LABELS: Record<LayoutGroup, string> = {
  "1R": "원룸", "1K": "1K", "1DK": "1DK", "1LDK": "1LDK", "2K": "2K·2DK", "2LDK": "2LDK", "3+": "방 3개 이상",
};

export const KINDS = ["mansion", "apartment", "house"] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_LABELS: Record<Kind, string> = { mansion: "맨션", apartment: "아파트", house: "단독·기타" };

export const SORTS = ["cut", "cut-yen", "recent", "cheap", "per-m2", "large", "new"] as const;
export type Sort = (typeof SORTS)[number];
export const SORT_LABELS: Record<Sort, string> = {
  cut: "인하율 큰 순", "cut-yen": "인하액 큰 순", recent: "최근 인하 순", cheap: "월 합계 낮은 순",
  "per-m2": "㎡당 낮은 순", large: "넓은 순", new: "새로 나온 순",
};

/** S (storage) rooms belong to the layout without the S. */
export function layoutGroup(layout: string): LayoutGroup | null {
  if (layout === "ワンルーム") return "1R";
  const match = /^(\d+)S?(K|DK|LDK)$/.exec(layout);
  if (!match) return null;
  const rooms = Number(match[1]);
  if (rooms >= 3) return "3+";
  if (rooms === 2) return match[2] === "LDK" ? "2LDK" : "2K";
  return rooms === 1 ? `1${match[2] as "K" | "DK" | "LDK"}` : null;
}

export function kindOf(label: string): Kind {
  return label === "賃貸マンション" ? "mansion" : label === "賃貸アパート" ? "apartment" : "house";
}

export const searchText = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

export interface RentalFilters {
  dropsOnly: boolean;
  minTotal: number | null; // yen per month, rent + fee
  maxTotal: number | null;
  minArea: number | null;
  maxArea: number | null;
  layouts: LayoutGroup[];
  kinds: Kind[];
  maxWalk: number | null;
  maxAge: number | null;
  minFloor: number | null;
  noDeposit: boolean;
  noKeyMoney: boolean;
  text: string;
  sort: Sort;
}

export const EMPTY_FILTERS: RentalFilters = {
  dropsOnly: false, minTotal: null, maxTotal: null, minArea: null, maxArea: null, layouts: [], kinds: [],
  maxWalk: null, maxAge: null, minFloor: null, noDeposit: false, noKeyMoney: false, text: "", sort: "cut",
};

/** The wishes confirmed on 2026-12-20. */
export const MY_FILTERS: RentalFilters = {
  ...EMPTY_FILTERS, maxTotal: 180_000, minArea: 35, layouts: ["1K", "1DK", "1LDK"], kinds: ["mansion"], maxWalk: 10,
};

const NUMBERS = { minTotal: 100_000_000, maxTotal: 100_000_000, minArea: 10_000, maxArea: 10_000, maxWalk: 999, maxAge: 999, minFloor: 99 } as const;
const FLAGS = ["dropsOnly", "noDeposit", "noKeyMoney"] as const;
const LISTS = { layouts: LAYOUT_GROUPS, kinds: KINDS } as const;
const TEXT_LIMIT = 60;

export function filtersToQuery(filters: RentalFilters): URLSearchParams {
  const query = new URLSearchParams();
  for (const key of Object.keys(NUMBERS) as (keyof typeof NUMBERS)[]) if (filters[key] !== null) query.set(key, String(filters[key]));
  for (const key of FLAGS) if (filters[key]) query.set(key, "1");
  for (const key of ["layouts", "kinds"] as const) if (filters[key].length) query.set(key, filters[key].join(","));
  const text = filters.text.trim().slice(0, TEXT_LIMIT);
  if (text) query.set("text", text);
  if (filters.sort !== EMPTY_FILTERS.sort) query.set("sort", filters.sort);
  return query;
}

/** Returns null for anything outside the allowlist. */
export function parseQuery(query: URLSearchParams): { filters: RentalFilters; page: number } | null {
  const filters: RentalFilters = { ...EMPTY_FILTERS };
  let page = 1;
  for (const [key, value] of query) {
    if (query.getAll(key).length > 1) return null;
    if (key === "page") {
      if (!/^[1-9]\d{0,4}$/.test(value)) return null;
      page = Number(value);
    } else if (Object.hasOwn(NUMBERS, key)) {
      const name = key as keyof typeof NUMBERS;
      if (!/^\d+(\.\d+)?$/.test(value) || Number(value) > NUMBERS[name]) return null;
      filters[name] = Number(value);
    } else if ((FLAGS as readonly string[]).includes(key)) {
      if (value !== "1") return null;
      filters[key as (typeof FLAGS)[number]] = true;
    } else if (Object.hasOwn(LISTS, key)) {
      const allowed: readonly string[] = LISTS[key as keyof typeof LISTS];
      const values = value.split(",");
      if (new Set(values).size !== values.length || values.some((item) => !allowed.includes(item))) return null;
      Object.assign(filters, { [key]: values });
    } else if (key === "text") {
      if (value.length > TEXT_LIMIT) return null;
      filters.text = value;
    } else if (key === "sort") {
      if (!(SORTS as readonly string[]).includes(value)) return null;
      filters.sort = value as Sort;
    } else return null;
  }
  return { filters, page };
}

export interface RentalItem {
  id: string;
  building: string;
  address: string;
  access: string;
  floor: string;
  layout: string;
  areaM2: number;
  ageYears: number | null;
  total: number | null;
  rent: number | null;
  fee: number | null;
  deposit: number | null;
  keyMoney: number | null;
  url: string;
  firstDay: string;
  /** Set only while the current price is still the reduced one. */
  cut: { kind: "confirmed" | "relisted"; before: number; day: string; percent: number } | null;
  initialCut: boolean;
  /** What fell in the newest initial-cost cut, e.g. "보증금 200,000엔 → 100,000엔". Null without an active one. */
  initialCutDetail: string | null;
}

export interface CollectionProblem { status: "incomplete" | "halted" | "running"; reason: string | null; day: string }

export interface RentalPage {
  state: "ready";
  collectedAt: string;
  completeRuns: number;
  /** Set when the newest attempt did not finish normally. */
  problem: CollectionProblem | null;
  matched: number;
  matchedCuts: number;
  medianPerM2: number | null;
  page: number;
  pages: number;
  items: RentalItem[];
}
export type RentalResult = RentalPage | { state: "empty"; problem: CollectionProblem | null } | { state: "outdated" } | { state: "unavailable" };
export interface PricePoint { from: string; to: string; total: number | null }
