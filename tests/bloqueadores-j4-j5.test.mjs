import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPublicFeedHandler, classifyFeedError, filterPublishableOffers } from '../lib/public-offers-feed.js';
import { isWhatsappManualLocked, evaluateWhatsappManualSend, WHATSAPP_MANUAL_LOCKED_CONFIG } from '../lib/whatsapp-destination-core.js';
import { createKeyedRateLimiter, enforcePublicRateLimit } from '../lib/security.js';

const read = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const quietLog = { warn() {} };

function fakeRes() {
  return {
    headers: {}, body: null, statusCode: 200,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const rateLimitError = () => Object.assign(new Error('Too Many Requests'), { status: 429, retryAfterSeconds: 900 });

// ---------- J4: vazio honesto sob 429/falha ----------

test('J4 429 do provedor: 503 unavailable, total null (não zero), Retry-After', async () => {
  const handler = createPublicFeedHandler({
    db: { query: async () => { throw rateLimitError(); } },
    storage: {}, publicFeedImages: async rows => rows, log: quietLog,
    now: () => new Date('2026-12-27T18:00:00Z'),
  });
  const res = fakeRes();
  await handler({ query: {} }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.status, 'unavailable');
  assert.equal(res.body.code, 'FEED_RATE_LIMITED');
  assert.equal(res.body.total, null);
  assert.deepEqual(res.body.offers, []);
  assert.equal(res.body.retryAfterSeconds, 900);
  assert.equal(res.headers['Retry-After'], '900');
  assert.equal(res.headers['Cache-Control'], 'no-store');
});

test('J4 falha genérica do banco: 503 FEED_UNAVAILABLE sem vazar detalhe', async () => {
  const handler = createPublicFeedHandler({
    db: { query: async () => { throw new Error('secret db host xyz'); } },
    storage: {}, publicFeedImages: async rows => rows, log: quietLog,
  });
  const res = fakeRes();
  await handler({ query: { catalog: '1' } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.status, 'unavailable');
  assert.equal(res.body.code, 'FEED_UNAVAILABLE');
  assert.equal(res.body.total, null);
  assert.deepEqual(res.body.categories, []);
  assert.ok(!JSON.stringify(res.body).includes('secret'));
});

test('J4 zero de verdade continua 200 empty (distinto de unavailable)', async () => {
  const handler = createPublicFeedHandler({
    db: { query: async () => ({ rows: [{ total: 0 }] }) },
    storage: {}, publicFeedImages: async rows => rows, log: quietLog,
  });
  const res = fakeRes();
  await handler({ query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.status, 'empty');
  assert.equal(res.body.total, 0);
});

test('J4 último catálogo bom é servido stale rotulado, depois expira p/ 503', async () => {
  let clock = new Date('2026-12-27T18:00:00Z');
  let fail = false, calls = 0;
  const handler = createPublicFeedHandler({
    db: { query: async () => {
      if (fail) throw rateLimitError();
      return ++calls === 1 ? { rows: [{ total: 1 }] }
        : { rows: [{ id: 'o1', title: 'Oferta', currentPrice: 19990, affiliateUrl: 'https://example.com/x' }] };
    } },
    storage: {}, publicFeedImages: async rows => rows, log: quietLog,
    now: () => clock,
  });
  const ok = fakeRes(); await handler({ query: {} }, ok);
  assert.equal(ok.body.status, 'live');

  fail = true;
  clock = new Date(clock.getTime() + 2 * 60 * 1000);
  const stale = fakeRes(); await handler({ query: {} }, stale);
  assert.equal(stale.statusCode, 200);
  assert.equal(stale.body.status, 'stale');
  assert.equal(stale.body.stale, true);
  assert.equal(stale.body.code, 'FEED_STALE_CACHE');
  assert.equal(stale.body.generatedAt, '2026-12-27T18:00:00.000Z');
  assert.equal(stale.body.total, 1);
  assert.equal(stale.body.offers[0].id, 'o1');
  assert.equal(stale.headers['Retry-After'], '900');

  clock = new Date(clock.getTime() + 10 * 60 * 1000);
  const gone = fakeRes(); await handler({ query: {} }, gone);
  assert.equal(gone.statusCode, 503);
  assert.equal(gone.body.status, 'unavailable');
  assert.equal(gone.body.total, null);
});

test('J4 item filtrado na saída é logado e contado, nunca some em silêncio', async () => {
  const warnings = [];
  const { offers, filteredOut } = filterPublishableOffers([
    { id: 'ok', currentPrice: 100, affiliateUrl: 'https://example.com/a' },
    { id: 'sem-preco', currentPrice: 0, affiliateUrl: 'https://example.com/b' },
    { id: 'http', currentPrice: 100, affiliateUrl: 'http://example.com/c' },
  ], { warn: (...args) => warnings.push(args.join(' ')) });
  assert.deepEqual(offers.map(o => o.id), ['ok']);
  assert.equal(filteredOut, 2);
  assert.match(warnings[0], /sem-preco/);
  assert.match(warnings[0], /NON_HTTPS_AFFILIATE_URL/);

  let calls = 0;
  const handler = createPublicFeedHandler({
    db: { query: async () => (++calls === 1 ? { rows: [{ total: 2 }] }
      : { rows: [
          { id: 'ok', currentPrice: 100, affiliateUrl: 'https://example.com/a' },
          { id: 'ruim', currentPrice: -1, affiliateUrl: 'https://example.com/b' },
        ] }) },
    storage: {}, publicFeedImages: async rows => rows, log: quietLog,
  });
  const res = fakeRes(); await handler({ query: {} }, res);
  assert.equal(res.body.filteredOut, 1);
  assert.deepEqual(res.body.offers.map(o => o.id), ['ok']);
});

test('J4 classifyFeedError: retry-after com piso/teto e default', () => {
  assert.equal(classifyFeedError(rateLimitError()).retryAfterSeconds, 900);
  assert.equal(classifyFeedError({ status: 429, retryAfterSeconds: 999999 }).retryAfterSeconds, 3600);
  assert.equal(classifyFeedError({ status: 429 }).retryAfterSeconds, 60);
  assert.equal(classifyFeedError(new Error('rate limit exceeded')).code, 'FEED_RATE_LIMITED');
  assert.equal(classifyFeedError(new Error('boom')).code, 'FEED_UNAVAILABLE');
});

test('J4 rate limit público (429 próprio) também é unavailable com code', () => {
  const limiter = createKeyedRateLimiter({ windowMs: 60_000, max: 1 });
  const req = { headers: { 'x-forwarded-for': '203.0.113.9' } };
  assert.equal(enforcePublicRateLimit(limiter, req, fakeRes()), true);
  const res = fakeRes();
  assert.equal(enforcePublicRateLimit(limiter, req, res), false);
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.status, 'unavailable');
  assert.equal(res.body.code, 'RATE_LIMITED');
  assert.ok(res.headers['Retry-After']);
});

test('J4 offers-feed com token e handler legado seguem o mesmo contrato', () => {
  const tokenFeed = read('api/public/offers-feed.js');
  assert.match(tokenFeed, /status: 'unavailable'/);
  assert.match(tokenFeed, /total: null/);
  assert.match(tokenFeed, /affiliate_url LIKE 'https:\/\/%'/);
  assert.match(tokenFeed, /original_price IS NOT DISTINCT FROM/);
  const legacy = read('supabase/functions/radar-offers-feed/handler.js');
  assert.match(legacy, /status:'unavailable'/);
  assert.match(legacy, /FEED_RATE_LIMITED/);
  assert.match(legacy, /total:null/);
});

// ---------- J5: trava do manual de WhatsApp ----------

test('J5 padrão é travado: ausente, true ou lixo fecham; só false explícito abre', () => {
  assert.equal(WHATSAPP_MANUAL_LOCKED_CONFIG, 'radar_whatsapp_manual_locked');
  for (const value of [undefined, null, '', 'true', 'TRUE', '1', 'sim', 'unlocked', ' false ']) {
    // ' false ' com espaços é o destravamento explícito tolerado; resto trava.
    assert.equal(isWhatsappManualLocked(value), value !== ' false ', String(value));
  }
  assert.equal(isWhatsappManualLocked('false'), false);
  assert.equal(isWhatsappManualLocked('FALSE'), false);
  const toml = read('hatchable.toml');
  assert.match(toml, /name = "radar_whatsapp_manual_locked"[\s\S]{0,120}default = "true"/);
});

test('J5 travado recusa manual WhatsApp mesmo com confirmação e conexão ok', () => {
  const gate = evaluateWhatsappManualSend({
    platform: 'WHATSAPP', destinationType: 'GROUP', lockValue: undefined,
    confirmed: true, connectionVerified24h: true, channelReady: true,
  });
  assert.equal(gate.allowed, false);
  assert.equal(gate.code, 'WHATSAPP_MANUAL_LOCKED');
  assert.equal(gate.status, 423);
});

test('J5 destravado ainda exige confirmação + conexão verificada 24h/canal pronto', () => {
  const base = { platform: 'WHATSAPP', destinationType: 'GROUP', lockValue: 'false', confirmed: true, connectionVerified24h: true, channelReady: true };
  assert.equal(evaluateWhatsappManualSend(base).allowed, true);
  assert.equal(evaluateWhatsappManualSend({ ...base, confirmed: undefined }).code, 'WHATSAPP_MANUAL_CONFIRMATION_REQUIRED');
  assert.equal(evaluateWhatsappManualSend({ ...base, confirmed: 'true' }).allowed, true);
  assert.equal(evaluateWhatsappManualSend({ ...base, connectionVerified24h: false }).code, 'WHATSAPP_GROUP_CONNECTION_UNVERIFIED');
  assert.equal(evaluateWhatsappManualSend({ ...base, destinationType: 'CHANNEL', channelReady: false }).code, 'WHATSAPP_CHANNEL_NOT_READY');
  assert.equal(evaluateWhatsappManualSend({ ...base, destinationType: 'COMMUNITY' }).code, 'WHATSAPP_DESTINATION_WITHOUT_DELIVERER');
});

test('J5 Telegram manual não é afetado pela trava', () => {
  assert.equal(evaluateWhatsappManualSend({ platform: 'TELEGRAM', lockValue: undefined }).allowed, true);
});

test('J5 fiação: data.js trava+confirma+registra; recorrência trava; painel confirma', () => {
  const data = read('api/data.js');
  assert.match(data, /evaluateWhatsappManualSend/);
  assert.match(data, /confirmWhatsappManual/);
  assert.match(data, /WHATSAPP_MANUAL_ENQUEUE/);
  assert.match(data, /INSERT INTO activity_log\(account_id,event_type,title,details,status\) SELECT/);
  const recurrences = read('lib/recurrences.js');
  assert.match(recurrences, /isWhatsappManualLocked/);
  assert.match(recurrences, /WHATSAPP_MANUAL_LOCKED/);
  const panel = read('public/radar.js');
  assert.match(panel, /confirmWhatsappManual = "true"/);
  assert.match(panel, /radar_whatsapp_manual_locked/);
});
