import type { Quarter } from "../../src/types/market.ts";
import { isQuarter } from "../../src/lib/domain/quarters.ts";

export type IngestErrorCode =
  | "INGEST_ARGUMENTS" | "INGEST_CRITERIA" | "INGEST_ENV" | "INGEST_VALIDATION" | "INGEST_REFERENCE_EMPTY" | "INGEST_PUBLISH" | "INGEST_FAILED"
  | "INGEST_MLIT_AUTH" | "INGEST_MLIT_SCHEMA" | "INGEST_MLIT_HTTP" | "INGEST_MLIT_REDIRECT"
  | "INGEST_MLIT_RATE_LIMIT" | "INGEST_MLIT_SERVER" | "INGEST_MLIT_NETWORK";

/** Deliberately contains no cause, URL, response body, credentials, or source row. */
export class IngestError extends Error {
  readonly code: IngestErrorCode;
  constructor(code: IngestErrorCode) {
    super(code);
    this.name = "IngestError";
    this.code = code;
  }
}

export interface MlitDependencies {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
export type MlitRow = Record<string, unknown>;

function parseRows(payload: unknown, quarter: Quarter): MlitRow[] {
  const invalid = (): never => { throw new IngestError("INGEST_MLIT_SCHEMA"); };
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return invalid();
  const envelope = payload as Record<string, unknown>;
  if (envelope.status !== "OK" || !Array.isArray(envelope.data)) return invalid();
  const expectedPeriod = `${quarter.slice(0, 4)}年第${quarter.at(-1)}四半期`;
  for (const value of envelope.data) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
    const row = value as MlitRow;
    for (const field of ["PriceCategory", "Type", "MunicipalityCode", "Period", "TradePrice", "Area"]) {
      if (typeof row[field] !== "string") return invalid();
    }
    // A different source/quarter is a broken response contract, not an empty sample.
    // Type, ward, Use and numeric content are filtered by the shared domain next.
    if (row.PriceCategory !== "不動産取引価格情報" || row.Period !== expectedPeriod) return invalid();
  }
  return envelope.data as MlitRow[];
}

/** Official contract: https://www.reinfolib.mlit.go.jp/help/apiManual/xit001
 * Fixed endpoint, no redirect, three total attempts for transient failures only.
 */
export async function fetchQuarter(quarter: Quarter, key: string, dependencies: MlitDependencies = {}): Promise<MlitRow[]> {
  if (!isQuarter(quarter)) throw new IngestError("INGEST_ARGUMENTS");
  if (typeof key !== "string" || !key || /\s/.test(key)) throw new IngestError("INGEST_ENV");
  const fetchImpl = dependencies.fetchImpl ?? fetch;
  const sleep = dependencies.sleep ?? pause;
  const url = new URL("https://www.reinfolib.mlit.go.jp/ex-api/external/XIT001");
  url.search = new URLSearchParams({ year: quarter.slice(0, 4), quarter: quarter.at(-1)!, area: "13", priceClassification: "01", language: "ja" }).toString();
  for (let attempt = 0; attempt < 3; attempt++) {
    let transient: IngestErrorCode = "INGEST_MLIT_NETWORK";
    let response: Response | undefined;
    try {
      response = await fetchImpl(url, {
        headers: { "Ocp-Apim-Subscription-Key": key }, redirect: "manual", signal: AbortSignal.timeout(20_000),
      });
    } catch { /* Network/timeout errors are safe to retry; never retain their contents. */ }
    if (response) {
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        if (response.status === 404) return [];
        if (response.status === 401 || response.status === 403) throw new IngestError("INGEST_MLIT_AUTH");
        if (response.status >= 300 && response.status < 400) throw new IngestError("INGEST_MLIT_REDIRECT");
        if (response.status === 429) transient = "INGEST_MLIT_RATE_LIMIT";
        else if (response.status >= 500 && response.status <= 599) transient = "INGEST_MLIT_SERVER";
        else throw new IngestError("INGEST_MLIT_HTTP");
      } else {
        let body: string | undefined;
        try { body = await response.text(); } catch { /* Interrupted streams are network failures. */ }
        if (body !== undefined) {
          let payload: unknown;
          try { payload = JSON.parse(body); } catch { throw new IngestError("INGEST_MLIT_SCHEMA"); }
          return parseRows(payload, quarter);
        }
      }
    }
    if (attempt === 2) throw new IngestError(transient);
    await sleep(2000 * (attempt + 1));
  }
  throw new IngestError("INGEST_MLIT_NETWORK");
}
