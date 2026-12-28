import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePublicFeedQuery, buildPublicFeedQueries, createPublicFeedHandler } from '../lib/public-offers-feed.js';

function fakeRes() {
  return {
    headers: {}, body: null,
    setHeader(k, v) { this.headers[k] = v; },
    json(body) { this.body = body; return this; },
  };
}

test('parse clamps pagination and sanitizes filters', () => {
  const parsed = parsePublicFeedQuery({ page: '999999', limit: '500', q: 'x'.repeat(200), sort: 'evil', store: ['Shopee', 'Shopee', ''] });
  assert.equal(parsed.page, 10000);
  assert.equal(parsed.limit, 60);
  assert.equal(parsed.q.length, 120);
  assert.equal(parsed.sort, 'recent');
  assert.deepEqual(parsed.stores, ['Shopee']);
});

test('queries keep eligibility gate and parameterize every filter', () => {
  const parsed = parsePublicFeedQuery({ q: "a'; DROP TABLE offers;--", category: 'Casa', store: ['Shopee', 'Amazon'] });
  const { countSql, countParams, rowsSql, rowsParams } = buildPublicFeedQueries(parsed);
  assert.match(countSql, /status IN \('APPROVED','PUBLISHED'\)/);
  assert.match(countSql, /source_type IN \('OFFICIAL_API','MANUAL_AFFILIATE_PAGE'\)/);
  assert.match(countSql, /interval '24 hours'/);
  assert.ok(!countSql.includes('DROP TABLE'));
  assert.ok(countParams.some(p => String(p).includes('DROP TABLE')));
  assert.equal(rowsParams.length, countParams.length + 2);
  assert.match(rowsSql, /LIMIT \$\d+ OFFSET \$\d+/);
});

test('empty catalog is honest: 200 shape, zero offers, status empty, no fabrication', async () => {
  const handler = createPublicFeedHandler({
    db: { query: async () => ({ rows: [{ total: 0 }] }) },
    storage: {}, publicFeedImages: async rows => rows,
    now: () => new Date('2026-12-26T10:00:00Z'),
  });
  const res = fakeRes();
  await handler({ query: {} }, res);
  assert.equal(res.body.total, 0);
  assert.deepEqual(res.body.offers, []);
  assert.equal(res.body.status, 'empty');
  assert.equal(res.body.priceUnit, 'BRL_CENTS');
  assert.match(res.body.message, /Nenhuma oferta verificada/);
  assert.equal(res.headers['Cache-Control'], 'public, max-age=60, stale-while-revalidate=240, stale-if-error=300');
});

test('catalog derives categories/stores only from eligible offers', async () => {
  const handler = createPublicFeedHandler({
    db: { query: async () => ({ rows: [{ category: 'Casa', store: 'Shopee' }, { category: 'Casa', store: 'Amazon' }, { category: null, store: 'Shopee' }] }) },
    storage: {}, publicFeedImages: async rows => rows,
  });
  const res = fakeRes();
  await handler({ query: { catalog: '1' } }, res);
  assert.deepEqual(res.body.categories, ['Casa']);
  assert.deepEqual(res.body.stores, ['Amazon', 'Shopee']);
  assert.equal(res.body.status, 'live');
});

test('live page passes rows through image hydration and reports hasMore', async () => {
  let calls = 0;
  const handler = createPublicFeedHandler({
    db: { query: async () => (++calls === 1 ? { rows: [{ total: 45 }] } : { rows: [{ id: '1', title: 'Oferta', currentPrice: 19990, affiliateUrl: 'https://example.com/oferta' }] }) },
    storage: {}, publicFeedImages: async rows => rows.map(r => ({ ...r, imageUrl: 'https://example.com/a.jpg' })),
  });
  const res = fakeRes();
  await handler({ query: { page: '1', limit: '30' } }, res);
  assert.equal(res.body.total, 45);
  assert.equal(res.body.hasMore, true);
  assert.equal(res.body.status, 'live');
  assert.equal(res.body.offers[0].currentPrice, 19990);
});
