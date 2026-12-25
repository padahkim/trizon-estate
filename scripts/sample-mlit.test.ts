import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseOptions,
  quartersEndingAt,
  numericShape,
  summarizeQuarter,
  fetchQuarter,
  runSample,
} from './sample-mlit.ts';

const row = (overrides: Record<string, unknown> = {}) => ({
  PriceCategory: '不動産取引価格情報', Type: '中古マンション等',
  MunicipalityCode: '13101', Period: '2025年第2四半期',
  Use: '住宅', Purpose: '住宅', TradePrice: '60000000', Area: '60',
  DistrictName: 'SYNTHETIC_PRIVATE_ADDRESS', ...overrides,
});
const payload = (rows: unknown[]) => ({ status: 'OK', data: rows });
const jsonResponse = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

test('requires one explicit quarter or latest discovery, rejecting unknown arguments', () => {
  assert.deepEqual(parseOptions(['--quarter', '2025-Q2']), { quarter: '2025-Q2', latest: false });
  assert.deepEqual(parseOptions(['--latest']), { latest: true });
  for (const args of [[], ['--quarter', '2025-Q5'], ['--latest', '--quarter', '2025-Q2'], ['--url', 'https://example.com']]) {
    assert.throws(() => parseOptions(args), /MLIT_SAMPLE_ARGUMENTS/);
  }
});

test('produces exactly 20 quarters across six calendar years for a Q2 endpoint', () => {
  const quarters = quartersEndingAt('2025-Q2');
  assert.equal(quarters.length, 20);
  assert.equal(quarters[0], '2020-Q3');
  assert.equal(quarters[19], '2025-Q2');
  assert.equal(new Set(quarters).size, 20);
  assert.throws(() => quartersEndingAt('2025-Q0'), /MLIT_SAMPLE_ARGUMENTS/);
});

test('classifies full numeric strings without parsing bounds, whitespace, or exponent forms', () => {
  for (const value of ['60', '60.5', '0.01']) assert.equal(numericShape(value), 'positive_decimal');
  for (const value of ['2000㎡以上', '100以下']) assert.equal(numericShape(value), 'bounded');
  for (const value of [' 60', '60 ', '1e3', '+60', '60m2', '1,000', '-1', 'Infinity', '以外']) {
    assert.equal(numericShape(value), 'other_string');
  }
  assert.equal(numericShape('0'), 'zero');
  assert.equal(numericShape(''), 'missing');
  assert.equal(numericShape(null), 'missing');
  assert.equal(numericShape(60), 'non_string');
});

test('counts all 23 wards including empty wards, preserves duplicate transactions', () => {
  const summary = summarizeQuarter(payload([row(), row()]), '2025-Q2');
  assert.equal(Object.keys(summary.wards).length, 23);
  assert.equal(summary.wards['13101'].strictUseHousing, 2);
  assert.equal(summary.wards['13123'].strictUseHousing, 0);
  assert.equal(summary.wards['13101'].validPriceAndArea, 2);
});

test('reports Use and Purpose independently without silently choosing a housing definition', () => {
  const summary = summarizeQuarter(payload([
    row(), row({ Use: '', Purpose: '住宅' }), row({ Use: '事務所', Purpose: '住宅' }),
    row({ Use: '住宅', Purpose: '' }), row({ Use: '住宅、店舗' }),
  ]), '2025-Q2');
  assert.equal(summary.wards['13101'].strictUseHousing, 2);
  assert.equal(summary.wards['13101'].strictPurposeHousing, 4);
  assert.equal(summary.wards['13101'].blankUseWithHousingPurpose, 1);
  assert.equal(summary.useDistribution['(empty)'], 1);
  assert.equal(summary.useDistribution['住宅、店舗'], 1);
});

test('excludes wrong category, type, quarter, outside wards, bounded and malformed numeric fields', () => {
  const summary = summarizeQuarter(payload([
    row(), row({ PriceCategory: '成約価格情報' }), row({ Type: '宅地(土地)' }),
    row({ MunicipalityCode: '13201' }), row({ Period: '2025年第1四半期' }),
    row({ Area: '2000㎡以上' }), row({ TradePrice: ' 60000000' }), row({ Area: '0' }),
  ]), '2025-Q2');
  assert.equal(summary.returnedRows, 8);
  assert.equal(summary.wards['13101'].validPriceAndArea, 1);
  assert.equal(summary.wards['13101'].condominiums, 4);
  assert.equal(summary.excluded.wrongCategory, 1);
  assert.equal(summary.excluded.wrongType, 1);
  assert.equal(summary.excluded.outsideWards, 1);
  assert.equal(summary.excluded.wrongPeriod, 1);
  assert.equal(summary.areaShapes.bounded, 1);
});

test('retains only aggregate counts, never raw transactions or exact numeric values', () => {
  const text = JSON.stringify(summarizeQuarter(payload([row()]), '2025-Q2'));
  for (const privateField of ['SYNTHETIC_PRIVATE_ADDRESS', '60000000', 'DistrictName', 'TradePrice']) {
    assert.equal(text.includes(privateField), false);
  }
});

test('rejects malformed successful payloads and missing required record fields', () => {
  for (const value of [{ data: [] }, { status: 'OK', data: null }, payload([null]), payload([{ Type: '中古マンション等' }])]) {
    assert.throws(() => summarizeQuarter(value, '2025-Q2'), /MLIT_SAMPLE_SCHEMA/);
  }
});

test('fixes the official host, Tokyo, Japanese language and transaction category and refuses redirects', async () => {
  let calls = 0;
  await fetchQuarter('2025-Q2', 'SYNTHETIC_KEY', {
    fetchImpl: async (input, init) => {
      calls++;
      const url = new URL(String(input));
      assert.equal(url.origin, 'https://www.reinfolib.mlit.go.jp');
      assert.equal(url.pathname, '/ex-api/external/XIT001');
      assert.equal(url.searchParams.get('area'), '13');
      assert.equal(url.searchParams.get('year'), '2025');
      assert.equal(url.searchParams.get('quarter'), '2');
      assert.equal(url.searchParams.get('language'), 'ja');
      assert.equal(url.searchParams.get('priceClassification'), '01');
      assert.equal(init?.redirect, 'error');
      assert.equal(new Headers(init?.headers).get('Ocp-Apim-Subscription-Key'), 'SYNTHETIC_KEY');
      return jsonResponse(payload([]));
    }, sleep: async () => {},
  });
  assert.equal(calls, 1);
});

test('distinguishes no data 404 from authentication, HTTP, and schema errors', async () => {
  assert.equal(await fetchQuarter('2025-Q2', 'key', {
    fetchImpl: async () => new Response('', { status: 404 }), sleep: async () => {},
  }), null);
  for (const status of [401, 403]) {
    let calls = 0;
    await assert.rejects(fetchQuarter('2025-Q2', 'key', {
      fetchImpl: async () => { calls++; return new Response('PRIVATE_ERROR_BODY', { status }); }, sleep: async () => {},
    }), /MLIT_SAMPLE_AUTH/);
    assert.equal(calls, 1);
  }
  await assert.rejects(fetchQuarter('2025-Q2', 'key', {
    fetchImpl: async () => jsonResponse({ status: 'ERROR', data: [] }), sleep: async () => {},
  }), /MLIT_SAMPLE_SCHEMA/);
});

test('retries network, 429 and 5xx at most three attempts including first request', async () => {
  for (const failure of ['network', 429, 503]) {
    let calls = 0;
    await assert.rejects(fetchQuarter('2025-Q2', 'key', {
      fetchImpl: async () => {
        calls++;
        if (failure === 'network') throw new Error('PRIVATE_ERROR_WITH_KEY');
        return new Response('PRIVATE_ERROR_BODY', { status: Number(failure) });
      }, sleep: async () => {},
    }), error => error instanceof Error && /^MLIT_SAMPLE_(NETWORK|HTTP)_FAILED$/.test(error.message));
    assert.equal(calls, 3);
  }
});

test('does not retry client errors or malformed JSON and does not propagate body details', async () => {
  for (const status of [400, 200]) {
    let calls = 0;
    await assert.rejects(fetchQuarter('2025-Q2', 'key', {
      fetchImpl: async () => { calls++; return new Response('PRIVATE_ERROR_BODY', { status }); }, sleep: async () => {},
    }), error => error instanceof Error && /^MLIT_SAMPLE_(HTTP_FAILED|SCHEMA)$/.test(error.message));
    assert.equal(calls, 1);
  }
});

test('refuses missing credentials without making a network request', async () => {
  await assert.rejects(runSample({ latest: true }, '', {
    fetchImpl: async () => { assert.fail('must not request'); }, sleep: async () => {},
  }), /MLIT_SAMPLE_KEY_REQUIRED/);
});

test('samples all 20 quarters sequentially and emits aggregate metadata only', async () => {
  let active = 0;
  let calls = 0;
  const result = await runSample({ quarter: '2025-Q2', latest: false }, 'SYNTHETIC_KEY', {
    fetchImpl: async input => {
      active++; calls++;
      assert.equal(active, 1);
      const url = new URL(String(input));
      const period = `${url.searchParams.get('year')}年第${url.searchParams.get('quarter')}四半期`;
      active--;
      return jsonResponse(payload([row({ Period: period })]));
    }, sleep: async () => {}, now: new Date('2026-11-07T00:00:00Z'),
  });
  assert.equal(calls, 20);
  assert.equal(result.referenceQuarter, '2025-Q2');
  assert.equal(result.quarters.length, 20);
  assert.equal(result.sampleCriteriaFinalized, false);
  assert.equal(JSON.stringify(result).includes('SYNTHETIC_KEY'), false);
});

test('latest discovery searches only completed quarters and reuses the successful response', async () => {
  const requested: string[] = [];
  const result = await runSample({ latest: true }, 'key', {
    fetchImpl: async input => {
      const url = new URL(String(input));
      const quarter = `${url.searchParams.get('year')}-Q${url.searchParams.get('quarter')}`;
      requested.push(quarter);
      if (quarter === '2026-Q3') return new Response('', { status: 404 });
      return jsonResponse(payload([row({ Period: `${url.searchParams.get('year')}年第${url.searchParams.get('quarter')}四半期` })]));
    }, sleep: async () => {}, now: new Date('2026-11-07T00:00:00Z'),
  });
  assert.equal(requested[0], '2026-Q3');
  assert.equal(result.referenceQuarter, '2026-Q2');
  assert.equal(requested.filter(q => q === '2026-Q2').length, 1);
  assert.equal(result.quarters.length, 20);
});
