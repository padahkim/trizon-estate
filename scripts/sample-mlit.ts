/** User-run preflight only. Reads inherited variables, never environment files.
 * Official contract: https://www.reinfolib.mlit.go.jp/help/apiManual/xit001
 * Raw rows exist only in memory. Output contains categorical distributions/counts.
 */
type Options = { quarter?: string; latest: boolean };
type Dependencies = { fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; now?: Date };
type Row = Record<string, unknown>;
type WardCounts = {
  condominiums: number; validPriceAndArea: number;
  strictUseHousing: number; strictPurposeHousing: number; blankUseWithHousingPurpose: number;
};
const ENDPOINT = 'https://www.reinfolib.mlit.go.jp/ex-api/external/XIT001';
const CATEGORY = '不動産取引価格情報';
const WARDS = Array.from({ length: 23 }, (_, i) => String(13101 + i));
const DECIMAL = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function quarterNumber(quarter: string): number {
  if (!/^(?:19|20)[0-9]{2}-Q[1-4]$/.test(quarter)) throw new Error('MLIT_SAMPLE_ARGUMENTS');
  return Number(quarter.slice(0, 4)) * 4 + Number(quarter.at(-1)) - 1;
}

function fromQuarterNumber(value: number): string {
  return `${Math.floor(value / 4)}-Q${value % 4 + 1}`;
}

export function quartersEndingAt(quarter: string): string[] {
  const last = quarterNumber(quarter);
  return Array.from({ length: 20 }, (_, i) => fromQuarterNumber(last - 19 + i));
}

export function parseOptions(args: string[]): Options {
  if (args.length === 1 && args[0] === '--latest') return { latest: true };
  if (args.length === 2 && args[0] === '--quarter') {
    quarterNumber(args[1]);
    return { quarter: args[1], latest: false };
  }
  throw new Error('MLIT_SAMPLE_ARGUMENTS');
}

export function numericShape(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'missing';
  if (typeof value !== 'string') return 'non_string';
  if (/(?:以上|以下)/u.test(value)) return 'bounded';
  if (!DECIMAL.test(value) || !Number.isFinite(Number(value))) return 'other_string';
  return Number(value) > 0 ? 'positive_decimal' : 'zero';
}

function rowsFrom(payload: unknown): Row[] {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('MLIT_SAMPLE_SCHEMA');
  const value = payload as Record<string, unknown>;
  if (value.status !== 'OK' || !Array.isArray(value.data)) throw new Error('MLIT_SAMPLE_SCHEMA');
  for (const row of value.data) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('MLIT_SAMPLE_SCHEMA');
    for (const field of ['PriceCategory', 'Type', 'MunicipalityCode', 'Period']) {
      if (typeof row[field] !== 'string') throw new Error('MLIT_SAMPLE_SCHEMA');
    }
  }
  return value.data as Row[];
}

function categoryLabel(value: unknown): string {
  if (value === '' || value === null || value === undefined) return '(empty)';
  // Only Japanese categorical values are copied; arbitrary text/identifiers are withheld.
  if (typeof value !== 'string' || value.length > 64 || !/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々ヶ、・（）()\s]+$/u.test(value) || /[\r\n\t]/.test(value)) {
    return '(unrecognized)';
  }
  return value;
}

function increment(counts: Record<string, number>, key: string) {
  counts[key] = (counts[key] ?? 0) + 1;
}

export function summarizeQuarter(payload: unknown, quarter: string) {
  quarterNumber(quarter);
  const rows = payload === null ? [] : rowsFrom(payload);
  const wards: Record<string, WardCounts> = Object.fromEntries(WARDS.map(code => [code, {
    condominiums: 0, validPriceAndArea: 0, strictUseHousing: 0,
    strictPurposeHousing: 0, blankUseWithHousingPurpose: 0,
  }]));
  const typeDistribution: Record<string, number> = {};
  const useDistribution: Record<string, number> = {};
  const purposeDistribution: Record<string, number> = {};
  const usePurposeDistribution: Record<string, number> = {};
  const priceCategoryDistribution: Record<string, number> = {};
  const areaShapes: Record<string, number> = {};
  const tradePriceShapes: Record<string, number> = {};
  const priceScaleCounts: Record<string, number> = {};
  const excluded = { outsideWards: 0, wrongCategory: 0, wrongType: 0, wrongPeriod: 0, invalidPriceOrArea: 0 };
  const expectedPeriod = `${quarter.slice(0, 4)}年第${quarter.at(-1)}四半期`;
  for (const row of rows) {
    const ward = wards[String(row.MunicipalityCode)];
    if (!ward) { excluded.outsideWards++; continue; }
    increment(priceCategoryDistribution, categoryLabel(row.PriceCategory));
    if (row.PriceCategory !== CATEGORY) { excluded.wrongCategory++; continue; }
    increment(typeDistribution, categoryLabel(row.Type));
    if (row.Type !== '中古マンション等') { excluded.wrongType++; continue; }
    if (row.Period !== expectedPeriod) { excluded.wrongPeriod++; continue; }
    ward.condominiums++;
    increment(useDistribution, categoryLabel(row.Use));
    increment(purposeDistribution, categoryLabel(row.Purpose));
    increment(usePurposeDistribution, `${categoryLabel(row.Use)} / ${categoryLabel(row.Purpose)}`);
    increment(areaShapes, numericShape(row.Area));
    increment(tradePriceShapes, numericShape(row.TradePrice));
    if (numericShape(row.Area) !== 'positive_decimal' || numericShape(row.TradePrice) !== 'positive_decimal') {
      excluded.invalidPriceOrArea++; continue;
    }
    const pricePerM2 = Number(row.TradePrice) / Number(row.Area);
    if (!Number.isFinite(pricePerM2) || pricePerM2 <= 0) { excluded.invalidPriceOrArea++; continue; }
    ward.validPriceAndArea++;
    if (row.Use === '住宅') ward.strictUseHousing++;
    if (row.Purpose === '住宅') ward.strictPurposeHousing++;
    if ((row.Use === '' || row.Use === null || row.Use === undefined) && row.Purpose === '住宅') ward.blankUseWithHousingPurpose++;
    const manYen = pricePerM2 / 10_000;
    increment(priceScaleCounts, manYen < 10 ? 'under_10_man_yen_m2' : manYen < 50 ? '10_to_under_50' : manYen < 100 ? '50_to_under_100' : manYen < 200 ? '100_to_under_200' : '200_or_more');
  }
  return {
    quarter, availability: payload === null ? 'http_404' : rows.length === 0 ? 'empty' : 'available',
    returnedRows: rows.length, wards, excluded, typeDistribution, useDistribution,
    purposeDistribution, usePurposeDistribution, priceCategoryDistribution,
    areaShapes, tradePriceShapes, priceScaleCounts,
  };
}

export async function fetchQuarter(quarter: string, key: string, dependencies: Dependencies = {}): Promise<unknown | null> {
  quarterNumber(quarter);
  const fetchImpl = dependencies.fetchImpl ?? fetch;
  const sleep = dependencies.sleep ?? pause;
  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({ year: quarter.slice(0, 4), quarter: quarter.at(-1)!, area: '13', priceClassification: '01', language: 'ja' }).toString();
  for (let attempt = 0; attempt < 3; attempt++) {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        headers: { 'Ocp-Apim-Subscription-Key': key },
        signal: AbortSignal.timeout(20_000), redirect: 'error',
      });
    } catch {
      if (attempt === 2) throw new Error('MLIT_SAMPLE_NETWORK_FAILED');
      await sleep(2_000 * (attempt + 1));
      continue;
    }
    if (response.status === 404) { await response.body?.cancel(); return null; }
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel(); throw new Error('MLIT_SAMPLE_AUTH');
    }
    if (!response.ok) {
      await response.body?.cancel();
      if ((response.status === 429 || response.status >= 500) && attempt < 2) {
        await sleep(2_000 * (attempt + 1)); continue;
      }
      throw new Error('MLIT_SAMPLE_HTTP_FAILED');
    }
    let payload: unknown;
    try { payload = await response.json(); } catch { throw new Error('MLIT_SAMPLE_SCHEMA'); }
    rowsFrom(payload);
    return payload;
  }
  throw new Error('MLIT_SAMPLE_NETWORK_FAILED');
}

export async function runSample(options: Options, key: string, dependencies: Dependencies = {}) {
  if (!key?.trim()) throw new Error('MLIT_SAMPLE_KEY_REQUIRED');
  const sleep = dependencies.sleep ?? pause;
  const now = dependencies.now ?? new Date();
  let referenceQuarter = options.quarter;
  let discovered: unknown;
  if (options.latest) {
    // A completed quarter with Tokyo transaction data is an observed candidate,
    // not proof of the nationwide publication schedule.
    const jst = new Date(now.getTime() + 9 * 60 * 60 * 1_000);
    const current = jst.getUTCFullYear() * 4 + Math.floor(jst.getUTCMonth() / 3);
    for (let offset = 1; offset <= 8; offset++) {
      const candidate = fromQuarterNumber(current - offset);
      const payload = await fetchQuarter(candidate, key, dependencies);
      if (payload !== null && rowsFrom(payload).length > 0) {
        referenceQuarter = candidate; discovered = payload; break;
      }
      await sleep(2_000);
    }
  }
  if (!referenceQuarter) throw new Error('MLIT_SAMPLE_NO_PUBLISHED_QUARTER');
  const quarters: ReturnType<typeof summarizeQuarter>[] = [];
  for (const quarter of quartersEndingAt(referenceQuarter)) {
    const payload = quarter === referenceQuarter && discovered !== undefined ? discovered : await fetchQuarter(quarter, key, dependencies);
    quarters.push(summarizeQuarter(payload, quarter));
    await sleep(2_000);
  }
  return {
    source: 'MLIT XIT001', sourceDocumentation: 'https://www.reinfolib.mlit.go.jp/help/apiManual/xit001',
    generatedAt: now.toISOString(), referenceQuarter, referenceSelection: options.latest ? 'latest_observed_tokyo_data' : 'explicit',
    sampleCriteriaFinalized: false,
    note: 'Candidate definitions only. Use and Purpose are distinct fields. No housing filter or sample threshold has been finalized.',
    quarters,
  };
}

if (import.meta.main) {
  if (process.argv.slice(2).join(' ') === '--help') {
    console.log('Usage: node scripts/sample-mlit.ts --latest | --quarter YYYY-QN\nRequires inherited MLIT_API_KEY. Emits aggregate JSON only; does not read environment files or write raw transactions.');
  } else {
    try {
      const result = await runSample(parseOptions(process.argv.slice(2)), process.env.MLIT_API_KEY ?? '');
      console.log(JSON.stringify(result, null, 2));
    } catch (error) {
      const message = error instanceof Error && /^MLIT_SAMPLE_[A-Z_]+$/.test(error.message) ? error.message : 'MLIT_SAMPLE_FAILED';
      console.error(message);
      process.exitCode = 1;
    }
  }
}
