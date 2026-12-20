import { createRequire } from "node:module";
import type { RentalRow } from "./types.ts";
import { normalizeText, parseAccess, parseArea, parseYen } from "./values.ts";

// The installed jsdom package has no TypeScript declarations.
const { JSDOM, VirtualConsole } = createRequire(import.meta.url)("jsdom") as {
  JSDOM: new (html: string, options: { virtualConsole: object }) => { window: Window & typeof globalThis };
  VirtualConsole: new () => object;
};

export interface ListPage {
  currentPage: number;
  lastPage: number;
  advertisedCount: number | null;
  rows: RentalRow[];
  problems: string[];
}

export class ListPageError extends Error {
  readonly code: "NOT_A_LIST" | "CHALLENGE" | "LOGIN";

  constructor(code: ListPageError["code"]) {
    super(code);
    this.name = "ListPageError";
    this.code = code;
  }
}

const origin = "https://suumo.jp";
const promotionHeading = "希望の条件に近い物件";

function text(root: ParentNode, selector: string): string {
  return root.querySelector(selector)?.textContent ?? "";
}

function nonListError(document: Document): ListPageError {
  const headings = Array.from(document.querySelectorAll("title, h1, h2, h3"))
    .map((element) => normalizeText(element.textContent ?? "")).join(" ");
  const body = normalizeText(document.body.textContent ?? "");
  if (/captcha|verify (?:that )?you are human|access (?:denied|verification|check)|アクセス(?:の|を|が)?(?:確認|制限|拒否)|ロボットではない|人間であること|セキュリティ(?:確認|チェック)/i.test(`${headings} ${body}`)
    || document.querySelector(".g-recaptcha, .h-captcha, #challenge-form, [name='cf-turnstile-response']")) {
    return new ListPageError("CHALLENGE");
  }
  if (/ログイン|\blog[ -]?in\b|\bsign[ -]?in\b/i.test(headings)
    || document.querySelector("form input[type='password']")) {
    return new ListPageError("LOGIN");
  }
  return new ListPageError("NOT_A_LIST");
}

function positivePage(raw: string): number | null {
  const value = normalizeText(raw);
  if (!/^\d+$/.test(value)) return null;
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : null;
}

function advertisedCount(raw: string): number | null {
  const match = /^(\d+|\d{1,3}(?:,\d{3})+) ?件(?: |$)/.exec(normalizeText(raw));
  if (!match) return null;
  const count = Number(match[1].replace(/,/g, ""));
  return Number.isSafeInteger(count) ? count : null;
}

function listingId(row: Element): string | null {
  const href = row.querySelector("a.js-cassette_link_href")?.getAttribute("href");
  if (!href) return null;
  const url = URL.parse(href, origin);
  if (!url || url.origin !== origin) return null;
  return /^\/chintai\/(jnc_\d{12})\/$/.exec(url.pathname)?.[1] ?? null;
}

function readRows(buildings: Element[]): Pick<ListPage, "rows" | "problems"> {
  const rows: RentalRow[] = [];
  const problems: string[] = [];
  let position = 0;
  for (const element of buildings) {
    const building = normalizeText(text(element, ".cassetteitem_content-title"));
    const address = normalizeText(text(element, ".cassetteitem_detail-col1"));
    const kind = normalizeText(text(element, ".cassetteitem_content-label"));
    const access = Array.from(element.querySelectorAll(".cassetteitem_detail-col2 .cassetteitem_detail-text"),
      (station) => parseAccess(station.textContent ?? ""));
    const ageRaw = text(element, ".cassetteitem_detail-col3 > div:nth-of-type(1)");
    const storiesRaw = text(element, ".cassetteitem_detail-col3 > div:nth-of-type(2)");

    for (const row of element.querySelectorAll("tr.js-cassette_link")) {
      position += 1;
      const id = listingId(row);
      const layout = normalizeText(text(row, ".cassetteitem_madori"));
      const areaM2 = parseArea(text(row, ".cassetteitem_menseki"));
      const invalidFields = Object.entries({ id, building, address, kind, layout, areaM2 })
        .filter(([, value]) => value === null || value === "");
      if (id === null || areaM2 === null || invalidFields.length > 0) {
        problems.push(...invalidFields.map(([field]) => `${field}:${position}`));
        continue;
      }

      const sourceIds = Array.from(row.querySelectorAll("input[name='bc']"),
        (input) => input.getAttribute("value") ?? "").filter((value) => /^\d{12}$/.test(value));
      rows.push({
        id,
        sourceIds,
        building,
        address,
        kind,
        floor: normalizeText(text(row, ":scope > td:nth-child(3)")),
        layout,
        areaM2,
        access,
        ageRaw,
        storiesRaw,
        rent: parseYen(text(row, ".cassetteitem_price--rent")),
        fee: parseYen(text(row, ".cassetteitem_price--administration")),
        deposit: parseYen(text(row, ".cassetteitem_price--deposit")),
        keyMoney: parseYen(text(row, ".cassetteitem_price--gratuity")),
        detailUrl: `${origin}/chintai/${id}/`,
      });
    }
  }
  return { rows, problems };
}

export function parseListPage(html: string): ListPage {
  // Default jsdom settings disable script execution and subresource loads.
  // A detached virtual console also prevents HTML/CSS diagnostics from leaking input.
  const { window } = new JSDOM(html, { virtualConsole: new VirtualConsole() });
  try {
    const document = window.document;
    const heading = Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6, [role='heading']"))
      .find((element) => normalizeText(element.textContent ?? "") === promotionHeading)
      ?? document.evaluate(`//*[normalize-space(text()) = '${promotionHeading}']`,
        document, null, window.XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    const beforePromotion = (element: Element) =>
      !heading || Boolean(element.compareDocumentPosition(heading) & element.DOCUMENT_POSITION_FOLLOWING);
    const marker = Array.from(document.querySelectorAll(".paginate_set-hit")).find(beforePromotion);
    const buildings = Array.from(document.querySelectorAll("div.cassetteitem")).filter(beforePromotion);
    if (!marker && buildings.length === 0) throw nonListError(document);

    const pagination = Array.from(document.querySelectorAll("ol.pagination-parts")).filter(beforePromotion);
    const current = pagination.flatMap((element) => Array.from(element.querySelectorAll("li.pagination-current")))
      .map((element) => positivePage(element.textContent ?? ""))
      .find((page) => page !== null) ?? 1;
    let lastPage = current;
    for (const element of pagination) {
      for (const link of element.querySelectorAll("a[href]")) {
        const url = URL.parse(link.getAttribute("href") ?? "", origin);
        const page = positivePage(url?.searchParams.get("page") ?? "");
        if (page !== null) lastPage = Math.max(lastPage, page);
      }
    }
    return {
      currentPage: current,
      lastPage,
      advertisedCount: advertisedCount(marker?.textContent ?? ""),
      ...readRows(buildings),
    };
  } finally {
    window.close();
  }
}
