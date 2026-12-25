import { createClient } from "@supabase/supabase-js";
import type { HousingRule, Quarter, SamplePolicy } from "../../src/types/market.ts";
import type { IngestSnapshot, QuarterPartition } from "../../src/types/ingest.ts";
import { aggregateMarket } from "../../src/lib/domain/aggregate.ts";
import { normalizeTransactions } from "../../src/lib/domain/normalize.ts";
import { quartersEndingAt } from "../../src/lib/domain/quarters.ts";
import type { IngestEnvironment } from "./env.ts";
import { fetchQuarter, IngestError, pause } from "./mlit.ts";
import type { MlitDependencies } from "./mlit.ts";

export interface IngestCriteria { housingRule: HousingRule; samplePolicy: SamplePolicy }
export interface IngestOptions { quarter: Quarter; criteria: IngestCriteria; mlitApiKey: string }
export interface IngestSummary { quarters: number; receivedRows: number; acceptedRows: number; excludedRows: number }
export type PublishSnapshot = (snapshot: IngestSnapshot) => Promise<void>;
export interface IngestDependencies extends MlitDependencies {
  now?: () => Date;
  publishSnapshot: PublishSnapshot;
}

function objectWithKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

/** Strict caller-supplied criteria. No sample or housing defaults exist. */
export function parseCriteria(value: unknown): IngestCriteria {
  const invalid = (): never => { throw new IngestError("INGEST_CRITERIA"); };
  if (!objectWithKeys(value, ["housingRule", "samplePolicy"])) return invalid();
  const { housingRule, samplePolicy } = value;
  if (!objectWithKeys(housingRule, ["allowedUses"]) || !objectWithKeys(samplePolicy, ["minSampleCount", "lowSampleThreshold"])) return invalid();
  const { allowedUses } = housingRule;
  if (!Array.isArray(allowedUses) || allowedUses.length === 0
    || Array.from(allowedUses).some((use) => typeof use !== "string" || !use || use.trim() !== use)
    || new Set(allowedUses).size !== allowedUses.length) return invalid();
  const { minSampleCount, lowSampleThreshold } = samplePolicy;
  if (typeof minSampleCount !== "number" || !Number.isSafeInteger(minSampleCount) || minSampleCount < 1
    || typeof lowSampleThreshold !== "number" || !Number.isSafeInteger(lowSampleThreshold) || lowSampleThreshold < minSampleCount) return invalid();
  return { housingRule: { allowedUses: [...allowedUses] }, samplePolicy: { minSampleCount, lowSampleThreshold } };
}

/** All collection and validation finish before the single write dependency is called. */
export async function ingest(options: IngestOptions, dependencies: IngestDependencies): Promise<IngestSummary> {
  const criteria = parseCriteria(options.criteria);
  let quarters: Quarter[];
  try { quarters = quartersEndingAt(options.quarter); } catch { throw new IngestError("INGEST_ARGUMENTS"); }
  const sleep = dependencies.sleep ?? pause;
  const replacements: IngestSnapshot["replacements"] = [];
  const partitions: QuarterPartition[] = [];
  const summary: IngestSummary = { quarters: 0, receivedRows: 0, acceptedRows: 0, excludedRows: 0 };
  for (const [index, quarter] of quarters.entries()) {
    const rows = await fetchQuarter(quarter, options.mlitApiKey, dependencies);
    // Tokyo always has sales, so an empty reference quarter is one that is not published yet.
    // Older quarters may be empty; publishing without the newest one would blank every current price.
    if (quarter === options.quarter && rows.length === 0) throw new IngestError("INGEST_REFERENCE_EMPTY");
    const normalized = normalizeTransactions(rows, quarter, criteria.housingRule);
    partitions.push({ source: "XIT001", quarter, transactions: normalized.transactions });
    replacements.push({ source: "XIT001", quarter, rows: rows.map((payload, i) => ({ rowOrdinal: i + 1, payload })) });
    summary.quarters++;
    summary.receivedRows += rows.length;
    summary.acceptedRows += normalized.transactions.length;
    summary.excludedRows += Object.values(normalized.excluded).reduce((total, count) => total + count, 0);
    if (index < quarters.length - 1) await sleep(2000);
  }
  let marketData: IngestSnapshot["marketData"];
  try {
    marketData = aggregateMarket(partitions, {
      referenceQuarter: options.quarter, collectedAt: (dependencies.now ?? (() => new Date()))().toISOString(),
    }, criteria.samplePolicy);
  } catch { throw new IngestError("INGEST_VALIDATION"); }
  try { await dependencies.publishSnapshot({ replacements, marketData }); } catch { throw new IngestError("INGEST_PUBLISH"); }
  return summary;
}

/** Operator-only supabase-js adapter. Future SQL signature: apply_market_snapshot(snapshot jsonb).
 * POST is deliberately not retried: an interrupted acknowledgement may already be committed.
 */
export function createPublisher(environment: Pick<IngestEnvironment, "supabaseUrl" | "serviceRoleKey">, dependencies: Pick<MlitDependencies, "fetchImpl"> = {}): PublishSnapshot {
  const client = createClient(environment.supabaseUrl, environment.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => (dependencies.fetchImpl ?? fetch)(input, { ...init, redirect: "manual" }) },
  });
  return async function publishSnapshot(snapshot) {
    try {
      const { error } = await client.rpc("apply_market_snapshot", { snapshot }).abortSignal(AbortSignal.timeout(20_000)).retry(false);
      if (error) throw new IngestError("INGEST_PUBLISH");
    } catch { throw new IngestError("INGEST_PUBLISH"); }
  };
}
