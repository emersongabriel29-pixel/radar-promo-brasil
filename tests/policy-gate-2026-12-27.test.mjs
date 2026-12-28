// Porta única de política + mídia inválida + fronteira do dia + corrida
// + cota 429 (2026-12-27). Sem envio real, sem coleta religada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  POLICY_ENTRIES, evaluatePolicyGate, loadPolicyCounts, policyClaimGuardSql,
  policyDestinationDaySlots, policyTurnSlots, saoPauloDayKey, saoPauloDayStart,
} from '../lib/policy-gate.js';
import {
  MEDIA_MAX_ATTEMPTS, classifyMediaError, planMediaFailure, validateOfferMedia, validateTextFallbackFields,
} from '../lib/media-policy.js';
import { createCallBudget, createReadCache, parseRetryAfterSeconds } from '../lib/collection-quota.js';
import { fetchWithRetry } from '../lib/http-retry.js';
import { claimStatements } from '../lib/delivery.js';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const pilot = { mode: 'pilot', maxPerTurn: 2, maxPerDestinationDay: 2 };
const emptyCounts = { byDestination: {}, dispatchingTotal: 0, publishedTodayTotal: 0 };

test('porta: lista piloto WhatsApp vazia barra todos os caminhos', () => {
  for (const entry of POLICY_ENTRIES) {
    const decision = evaluatePolicyGate({
      entry, platform: 'WHATSAPP', destinationId: 'g1', pilot,
      whatsapp: { pilotOpen: false, pilotDestinationIds: [] }, counts: emptyCounts, delivery: true,
    });
    assert.equal(decision.allowed, false, entry);
    assert.equal(decision.code, 'WHATSAPP_PILOT_NOT_OPEN', entry);
  }
  const foraDaLista = evaluatePolicyGate({
    entry: 'whatsapp-pull', platform: 'WHATSAPP', destinationId: 'g1', pilot,
    whatsapp: { pilotOpen: true, pilotDestinationIds: ['outro'] }, counts: emptyCounts, delivery: true,
  });
  assert.equal(foraDaLista.code, 'WHATSAPP_PILOT_DESTINATION_NOT_ALLOWED');
  const dentro = evaluatePolicyGate({
    entry: 'whatsapp-pull', platform: 'WHATSAPP', destinationId: 'g1', pilot,
    whatsapp: { pilotOpen: true, pilotDestinationIds: ['g1'] }, counts: emptyCounts, delivery: true,
  });
  assert.equal(dentro.allowed, true);
});

test('porta: teto 2/turno conta DISPATCHING de todos os caminhos juntos', () => {
  // Telegram já despachando 2: pull WhatsApp e manual não furam.
  const counts = { byDestination: {}, dispatchingTotal: 2, publishedTodayTotal: 0 };
  for (const entry of ['whatsapp-pull', 'scheduler', 'whatsapp-channel', 'social']) {
    const d = evaluatePolicyGate({ entry, platform: 'TELEGRAM', destinationId: 't1', pilot, counts, delivery: true });
    assert.equal(d.code, 'PILOT_TURN_CAP', entry);
  }
  assert.equal(policyTurnSlots({ pilot, counts }), 0);
  assert.equal(policyTurnSlots({ pilot, counts: { dispatchingTotal: 1 } }), 1);
  // Enfileirar não consome vaga do turno, mas respeita o teto do dia.
  const enqueue = evaluatePolicyGate({
    entry: 'manual', platform: 'TELEGRAM', destinationId: 't1', pilot, counts,
    delivery: true, turnCapApplies: false,
  });
  assert.equal(enqueue.allowed, true);
});

test('porta: teto 2/destino/dia soma publicado hoje + em voo, de qualquer caminho', () => {
  const counts = {
    byDestination: { g1: { publishedToday: 1, dispatching: 1, usedToday: 2 } },
    dispatchingTotal: 1, publishedTodayTotal: 1,
  };
  const d = evaluatePolicyGate({ entry: 'manual', platform: 'TELEGRAM', destinationId: 'g1', pilot, counts, delivery: true, turnCapApplies: false });
  assert.equal(d.code, 'PILOT_DESTINATION_DAY_CAP');
  assert.equal(policyDestinationDaySlots({ pilot, counts, destinationId: 'g1' }), 0);
  assert.equal(policyDestinationDaySlots({ pilot, counts, destinationId: 'g2' }), 2);
});

test('porta: freio 56/672, idempotência, dry-run e entrada desconhecida', () => {
  const full = evaluatePolicyGate({
    entry: 'automatic', platform: 'TELEGRAM', destinationId: 'g1', pilot,
    queueDepth: { destination: 56, total: 100 }, queueLimits: { perDestination: 56, total: 672 },
  });
  assert.equal(full.code, 'QUEUE_FULL_DESTINATION');
  const fullTotal = evaluatePolicyGate({
    entry: 'batch', platform: 'TELEGRAM', destinationId: 'g1', pilot,
    queueDepth: { destination: 1, total: 672 }, queueLimits: { perDestination: 56, total: 672 },
  });
  assert.equal(fullTotal.code, 'QUEUE_FULL_TOTAL');
  const dup = evaluatePolicyGate({
    entry: 'manual', platform: 'TELEGRAM', destinationId: 'g1', pilot,
    idempotencyKey: 'manual:o1:g1', existingIdempotencyKeys: ['manual:o1:g1'],
  });
  assert.equal(dup.code, 'POLICY_DUPLICATE_IDEMPOTENCY');
  const dry = evaluatePolicyGate({ entry: 'scheduler', platform: 'TELEGRAM', destinationId: 'g1', pilot: { mode: 'dry-run' }, delivery: true });
  assert.equal(dry.code, 'PILOT_DRY_RUN');
  assert.equal(evaluatePolicyGate({ entry: 'caminho-novo', pilot }).code, 'POLICY_ENTRY_UNKNOWN');
  // Live (opt-in explícito) restaura o ritmo: sem tetos do piloto.
  const live = evaluatePolicyGate({
    entry: 'scheduler', platform: 'TELEGRAM', destinationId: 'g1', pilot: { mode: 'live' },
    counts: { byDestination: { g1: { usedToday: 99 } }, dispatchingTotal: 99 }, delivery: true,
  });
  assert.equal(live.allowed, true);
});

test('fronteira do dia America/Sao_Paulo', () => {
  // 02:59Z = 23:59 do dia anterior em SP (UTC-3); 03:00Z vira o dia.
  assert.equal(saoPauloDayKey(new Date('2026-12-28T02:59:00Z')), '2026-12-27');
  assert.equal(saoPauloDayKey(new Date('2026-12-28T03:00:00Z')), '2026-12-28');
  assert.equal(saoPauloDayStart(new Date('2026-12-28T15:00:00Z')).toISOString(), '2026-12-28T03:00:00.000Z');
  assert.equal(saoPauloDayStart(new Date('2026-12-28T02:59:00Z')).toISOString(), '2026-12-27T03:00:00.000Z');
});

test('mídia: inválida cai pra texto pela porta única', () => {
  assert.equal(validateOfferMedia({ imageUrl: 'https://cdn.exemplo.com/foto.jpg' }).valid, true);
  assert.equal(validateOfferMedia({ imageStorageKey: 'offer-images/a1/o1.jpg' }).valid, true);
  assert.equal(validateOfferMedia({ contentType: 'MESSAGE' }).valid, true);
  assert.equal(validateOfferMedia({}).code, 'MEDIA_MISSING');
  assert.equal(validateOfferMedia({ imageUrl: 'http://cdn.exemplo.com/foto.jpg' }).code, 'MEDIA_URL_INVALID');
  assert.equal(validateOfferMedia({ imageUrl: 'https://cdn.exemplo.com/pagina' }).valid, false);
  const gate = evaluatePolicyGate({ entry: 'automatic', platform: 'TELEGRAM', destinationId: 'g1', pilot, media: { imageUrl: '' } });
  assert.equal(gate.allowed, true);
  assert.equal(gate.code, 'POLICY_ALLOWED_MEDIA_TEXT_FALLBACK');
  assert.equal(gate.fallback, 'text');
  // Tetos continuam valendo no fallback.
  const capped = evaluatePolicyGate({ entry: 'automatic', platform: 'TELEGRAM', destinationId: 'g1', pilot, delivery: true, counts: { byDestination: { g1: { usedToday: 2 } }, dispatchingTotal: 0 }, media: { imageUrl: '' } });
  assert.equal(capped.allowed, false);
  assert.equal(capped.code, 'PILOT_DESTINATION_DAY_CAP');
});

test('mídia: permanente cai pra texto; transitório retry teto 3 antes do fallback', () => {
  for (const code of ['MEDIA_URL_INVALID', 'MEDIA_IMAGE_NOT_FOUND', 'MEDIA_TYPE_UNSUPPORTED', 'MEDIA_SIZE_INVALID']) {
    const plan = planMediaFailure({ error: { code }, attempts: 1 });
    assert.equal(plan.status, 'TEXT_FALLBACK', code);
    assert.equal(plan.fallback, 'text', code);
    assert.equal(plan.nextAttemptSeconds, null, code);
  }
  assert.equal(classifyMediaError({ status: 404 }).kind, 'permanent');
  assert.equal(classifyMediaError({ message: 'Bad Request: wrong file identifier' }).kind, 'permanent');
  const first = planMediaFailure({ error: { code: 'MEDIA_FETCH_FAILED' }, attempts: 1 });
  assert.equal(first.status, 'RETRY');
  assert.equal(first.nextAttemptSeconds, 900);
  const second = planMediaFailure({ error: { code: 'MEDIA_STORAGE_FAILED' }, attempts: 2 });
  assert.equal(second.nextAttemptSeconds, 3600);
  const exhausted = planMediaFailure({ error: { code: 'MEDIA_FETCH_FAILED' }, attempts: MEDIA_MAX_ATTEMPTS });
  assert.equal(exhausted.status, 'TEXT_FALLBACK');
  assert.match(exhausted.reason, /MEDIA_RETRY_EXHAUSTED_TEXT_FALLBACK/);
  // Campos do fallback: só oferta atual revalidada.
  assert.equal(validateTextFallbackFields({ title: 'TV', currentPrice: 100, affiliateUrl: 'https://loja.exemplo/p' }).valid, true);
  assert.equal(validateTextFallbackFields({ title: '', currentPrice: 100, affiliateUrl: 'https://loja.exemplo/p' }).code, 'TEXT_FALLBACK_TITLE_MISSING');
  assert.equal(validateTextFallbackFields({ title: 'TV', currentPrice: 0, affiliateUrl: 'https://loja.exemplo/p' }).code, 'TEXT_FALLBACK_PRICE_INVALID');
  assert.equal(validateTextFallbackFields({ title: 'TV', currentPrice: 100, affiliateUrl: 'http://loja.exemplo/p' }).code, 'TEXT_FALLBACK_LINK_INVALID');
});

test('cota 429: orçamento por provedor barra antes de chamar', () => {
  let now = 1000000;
  const budget = createCallBudget({ maxCalls: 2, windowMs: 60000, now: () => now });
  assert.equal(budget.acquire('shopee').allowed, true);
  assert.equal(budget.acquire('shopee').allowed, true);
  const denied = budget.acquire('shopee');
  assert.equal(denied.allowed, false);
  assert.ok(denied.retryAfterSeconds >= 1);
  assert.equal(budget.acquire('aliexpress').allowed, true);
  now += 60000;
  assert.equal(budget.acquire('shopee').allowed, true);
});

test('cota 429: Retry-After em segundos e HTTP-date', () => {
  assert.equal(parseRetryAfterSeconds('120'), 120);
  assert.equal(parseRetryAfterSeconds(''), null);
  const now = new Date('2026-12-27T12:00:00Z');
  assert.equal(parseRetryAfterSeconds('Sun, 27 Dec 2026 12:02:00 GMT', now), 120);
});

test('cota 429: fetchWithRetry respeita Retry-After longo sem martelar', async () => {
  let calls = 0;
  const sleeps = [];
  const response = await fetchWithRetry('https://api.exemplo.com/x', {}, {
    fetchImpl: async () => { calls++; return new Response('{}', { status: 429, headers: { 'retry-after': '3600' } }); },
    sleepImpl: async (ms) => { sleeps.push(ms); },
  });
  assert.equal(response.status, 429);
  assert.equal(calls, 1);
  assert.deepEqual(sleeps, []);
});

test('cota 429: Retry-After curto espera o tempo pedido e tenta de novo', async () => {
  let calls = 0;
  const sleeps = [];
  const response = await fetchWithRetry('https://api.exemplo.com/x', {}, {
    fetchImpl: async () => {
      calls++;
      return calls === 1
        ? new Response('{}', { status: 429, headers: { 'retry-after': '2' } })
        : new Response('{"ok":true}', { status: 200 });
    },
    sleepImpl: async (ms) => { sleeps.push(ms); },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(sleeps, [2000]);
});

test('cota 429: orçamento esgotado nem chama; cache de leitura economiza cota', async () => {
  const budget = createCallBudget({ maxCalls: 1, windowMs: 60000 });
  let calls = 0;
  const fetchImpl = async () => { calls++; return new Response('{"ok":true}', { status: 200 }); };
  const cache = createReadCache({ ttlMs: 60000 });
  const first = await fetchWithRetry('https://api.exemplo.com/leitura', {}, { fetchImpl, budget, cache });
  assert.equal(first.status, 200);
  // Segunda leitura igual: cache, sem gastar orçamento nem rede.
  const second = await fetchWithRetry('https://api.exemplo.com/leitura', {}, { fetchImpl, budget, cache });
  assert.equal(await second.text(), '{"ok":true}');
  assert.equal(calls, 1);
  // Leitura diferente sem orçamento: erro tipado, nenhuma chamada sai.
  await assert.rejects(
    fetchWithRetry('https://api.exemplo.com/outra', {}, { fetchImpl, budget, cache }),
    (error) => error.code === 'COLLECTION_BUDGET_EXHAUSTED' && error.retryAfterSeconds >= 1,
  );
  assert.equal(calls, 1);
});

test('guarda atômica do claim carrega tetos e fronteira SP; live sem guarda', () => {
  const guard = policyClaimGuardSql(pilot);
  assert.match(guard, /America\/Sao_Paulo/);
  assert.match(guard, /status='DISPATCHING'\) < 2/);
  assert.equal(policyClaimGuardSql({ mode: 'live' }), '');
  const claim = claimStatements('p1', 'a1', null, null, false, { pilotOpen: true, pilotDestinationIds: ['g1'] }, pilot)[1];
  assert.match(claim.sql, /policy_turn/);
  assert.match(claim.sql, /policy_day/);
  // Sem política informada, o padrão é o piloto seguro (fail-closed).
  assert.match(claimStatements('p1', 'a1')[1].sql, /policy_turn/);
});

test('corrida simulada: turno concorrente de outro caminho é recusado pela guarda', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = new PGlite();
  await pg.exec(`
    CREATE TABLE publications (
      id text PRIMARY KEY, account_id text, group_id text, status text,
      published_at timestamptz, dispatch_token text
    );
    INSERT INTO publications VALUES
      ('t1','a1','g-telegram','READY',NULL,NULL),
      ('t2','a1','g-telegram-2','READY',NULL,NULL),
      ('w1','a1','g-whatsapp','READY',NULL,NULL),
      ('d1','a2','g-dia','PUBLISHED',(date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo') + interval '1 hour',NULL),
      ('d2','a2','g-dia','DISPATCHING',NULL,'tok'),
      ('d3','a2','g-dia','READY',NULL,NULL),
      ('ontem','a2','g-ontem','PUBLISHED',(date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo') - interval '1 hour',NULL),
      ('o1','a2','g-ontem','READY',NULL,NULL);
  `);
  const db = { query: (sql, params) => pg.query(sql, params) };
  const claim = async (id, accountId = 'a1') => {
    const result = await pg.query(
      `UPDATE publications p SET status='DISPATCHING', dispatch_token='tok-' || p.id
       WHERE p.id=$1 AND p.account_id=$2 AND p.status IN ('READY','RETRY')
       ${policyClaimGuardSql(pilot)} RETURNING p.id`, [id, accountId]);
    return result.rows.length === 1;
  };
  // Turno Telegram claim 2 (teto do turno).
  assert.equal(await claim('t1'), true);
  assert.equal(await claim('t2'), true);
  // Pull WhatsApp concorrente: recusado, mesmo com destino livre no dia.
  assert.equal(await claim('w1'), false);
  // Contagens do livro único somam todos os caminhos.
  const counts = await loadPolicyCounts(db, 'a1');
  assert.equal(counts.dispatchingTotal, 2);
  const countsDay = await loadPolicyCounts(db, 'a2');
  assert.equal(countsDay.byDestination['g-dia'].usedToday, 2);
  // Publicado ontem (SP) não consome o teto de hoje.
  assert.equal(countsDay.byDestination['g-ontem'], undefined);
  // Destino do dia cheio (publicado + em voo) recusa; outro destino passa.
  assert.equal(await claim('d3', 'a2'), false);
  assert.equal(await claim('o1', 'a2'), true);
  await pg.close();
});

test('contrato: todos os caminhos reais ligados à porta, fallback texto registrado', () => {
  const bridge = read('api/n8n/bridge.js');
  assert.match(bridge, /evaluatePolicyGate\(\{entry:'whatsapp-pull'/);
  assert.match(bridge, /policyTurnSlots/);
  const telegram = read('api/jobs/telegram.js');
  assert.match(telegram, /MEDIA_TEXT_FALLBACK_/);
  assert.match(telegram, /validateTextFallbackFields/);
  assert.match(telegram, /planMediaFailure/);
  assert.match(telegram, /policyClaimGuardSql\(pilot\)/);
  const channel = read('api/jobs/whatsapp-channel.js');
  assert.match(channel, /MEDIA_TEXT_FALLBACK_/);
  assert.match(channel, /policy: pilot/);
  assert.match(read('lib/autopilot.js'), /mediaTextFallback/);
  assert.match(read('api/data.js'), /entry:'manual'/);
  assert.match(read('api/data.js'), /entry:'quick-create'/);
  assert.match(read('api/batches.js'), /policyDestinationDaySlots/);
  assert.match(read('lib/recurrences.js'), /entry:'recurrence'/);
  const social = read('lib/social-autopilot.js');
  assert.doesNotMatch(social, /MAX_SAFE_INTEGER/);
  assert.match(social, /policy_day/);
  assert.match(read('api/clone/whatsapp-incoming.js'), /entry:'clone'/);
  assert.match(read('api/agents/social-media.js'), /entry:'social-agent'/);
  assert.match(read('lib/scheduler-now.js'), /recordPolicyDecision/);
  // Coleta com orçamento/cache, sem religar job nenhum.
  assert.match(read('api/jobs/shopee.js'), /budget:\{provider:'shopee'\}/);
  assert.match(read('api/jobs/aliexpress.js'), /budget: \{ provider: 'aliexpress' \}/);
  assert.match(read('api/jobs/lomadee.js'), /cache: method === 'GET'/);
});
