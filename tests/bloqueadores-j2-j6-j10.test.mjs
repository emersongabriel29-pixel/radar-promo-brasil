import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SELECTION_MAX_SCAN,
  SELECTION_PAGE_SIZE,
  effectiveSelectionPriority,
  pendingAgingBonus,
  selectionHeadBlocked,
  shouldContinueSelectionScan,
} from '../lib/auto-selection.js';
import { planEnqueue } from '../lib/queue-core.js';
import {
  isOfferExpired48h,
  isOfferVisible48h,
  notExpired48hSql,
  parseDispatchRecheckConfig,
  planDispatchRecheck,
} from '../lib/offer-expiry-core.js';
import { buildPublicFeedQueries, parsePublicFeedQuery } from '../lib/public-offers-feed.js';

const read = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const NOW = new Date('2026-12-27T18:00:00Z');
const hoursAgo = h => new Date(NOW.getTime() - h * 3600e3).toISOString();
const cand = (id, group, extra = {}) => ({
  offer_id: 'offer-' + id, group_id: group, priority: 50, tier: 0,
  idempotency_key: `radar:offer-${id}:${group}:2026-12-27`,
  offer_status: 'PENDING', source: 'SHOPEE', category_id: 'c' + id,
  offerCreatedAt: hoursAgo(1), ...extra,
});

// Simula a varredura do autopilot página a página com as mesmas funções
// puras do caminho real (shouldContinueSelectionScan + planEnqueue).
function simulateScan(pages, { depths = {}, totalDepth = 0, headroom = 56 } = {}) {
  const candidates = [];
  let scanned = 0, plan = planEnqueue([], depths, totalDepth, { perDestination: 56, total: 672 });
  for (const page of pages) {
    scanned += page.scanned;
    candidates.push(...page.candidates);
    plan = planEnqueue(candidates, depths, totalDepth, { perDestination: 56, total: 672 });
    if (!shouldContinueSelectionScan({
      scanned, pageFull: page.scanned >= SELECTION_PAGE_SIZE,
      accepted: plan.accepted.length, headroom, maxScan: SELECTION_MAX_SCAN,
    })) break;
  }
  return { plan, scanned };
}

test('J2: 200 primeiros inelegíveis não bloqueiam a oferta válida seguinte', () => {
  // Página 1: 200 ofertas sem preço oficial fresco -> nenhum candidato.
  // Página 2: a válida que antes ficava escondida atrás do corte.
  const { plan, scanned } = simulateScan([
    { scanned: 200, candidates: [] },
    { scanned: 1, candidates: [cand('valida', 'g1')] },
  ]);
  assert.equal(scanned, 201);
  assert.deepEqual(plan.accepted.map(x => x.offer_id), ['offer-valida']);
});

test('J2: cabeça só para destino cheio não bloqueia destino com vaga (backfill)', () => {
  const headFull = Array.from({ length: 200 }, (_, i) => cand('cheio' + i, 'g-cheio'));
  const { plan, scanned } = simulateScan([
    { scanned: 200, candidates: headFull },
    { scanned: 1, candidates: [cand('livre', 'g-livre')] },
  ], { depths: { 'g-cheio': 56 }, totalDepth: 56, headroom: 672 - 56 });
  assert.equal(scanned, 201);
  assert.deepEqual(plan.accepted.map(x => x.offer_id), ['offer-livre']);
  assert.equal(plan.byReason.QUEUE_FULL_DESTINATION, 200);
});

test('J2: varredura para no teto, sem vaga ou em página curta; cabeça travada alerta', () => {
  assert.equal(shouldContinueSelectionScan({ scanned: 200, pageFull: true, accepted: 0, headroom: 56 }), true);
  assert.equal(shouldContinueSelectionScan({ scanned: SELECTION_MAX_SCAN, pageFull: true, accepted: 0, headroom: 56 }), false);
  assert.equal(shouldContinueSelectionScan({ scanned: 200, pageFull: true, accepted: 0, headroom: 0 }), false);
  assert.equal(shouldContinueSelectionScan({ scanned: 200, pageFull: true, accepted: 56, headroom: 56 }), false);
  assert.equal(shouldContinueSelectionScan({ scanned: 37, pageFull: false, accepted: 0, headroom: 56 }), false);
  assert.equal(selectionHeadBlocked({
    scanned: SELECTION_MAX_SCAN, pageFull: true, accepted: 0, headroom: 56, blockedOrIneligible: 900,
  }), true);
  assert.equal(selectionHeadBlocked({
    scanned: 201, pageFull: false, accepted: 1, headroom: 56, blockedOrIneligible: 200,
  }), false);
});

test('J2: PENDING velho envelhece no máximo +3 e vence perto do empate', () => {
  // Aging teto +3 (trio go/no-go): 83 alcança 86 em 48h e vence fresca 85;
  // oferta muito pior (70) NÃO é promovida sobre 85 pelo tempo de espera.
  let wonAtHour = null;
  for (let age = 0; age <= 48; age++) {
    const old = effectiveSelectionPriority(
      { priority: 83, status: 'PENDING', createdAt: hoursAgo(age) }, NOW);
    const fresh = effectiveSelectionPriority(
      { priority: 85, status: 'PENDING', createdAt: hoursAgo(0) }, NOW);
    if (old > fresh && wonAtHour === null) wonAtHour = age;
  }
  assert.ok(wonAtHour !== null && wonAtHour < 48, 'vence em ' + wonAtHour + 'h');
  assert.equal(pendingAgingBonus({ status: 'PENDING', createdAt: hoursAgo(100) }, NOW), 3);
  assert.ok(effectiveSelectionPriority({ priority: 70, status: 'PENDING', createdAt: hoursAgo(48) }, NOW) < 85);
  assert.equal(pendingAgingBonus({ status: 'APPROVED', createdAt: hoursAgo(40) }, NOW), 0);
  // E no freio real: uma vaga, PENDING velha (83+2,5) entra, fresca (85) fica.
  const plan = planEnqueue([
    cand('fresca', 'g1', { priority: 85 }),
    cand('velha', 'g1', {
      priority: Math.round(effectiveSelectionPriority(
        { priority: 83, status: 'PENDING', createdAt: hoursAgo(40) }, NOW)),
      offerCreatedAt: hoursAgo(40),
    }),
  ], { g1: 55 }, 55, { perDestination: 56, total: 672 });
  assert.deepEqual(plan.accepted.map(x => x.offer_id), ['offer-velha']);
});

test('J2: contrato do seletor (paginação, aging no SQL, alerta de cabeça)', () => {
  const autopilot = read('lib/autopilot.js');
  assert.match(autopilot, /LIMIT \$3 OFFSET \$5/);
  assert.match(autopilot, /shouldContinueSelectionScan\(/);
  assert.match(autopilot, /selectionHeadBlocked\(/);
  assert.match(autopilot, /selection-head-blocked/);
  assert.match(autopilot, /effectiveSelectionPriority\(/);
  assert.match(autopilot, /o\.created_at ASC, d\.commission_rate DESC NULLS LAST, o\.id ASC/);
});

test('J6: fronteira de leitura 47h59 visível, 48h00 e 48h30 ocultas', () => {
  const at = h => ({ status: 'APPROVED', lastOfficialVerifiedAt: hoursAgo(h), createdAt: hoursAgo(500) });
  assert.equal(isOfferVisible48h(at(47 + 59 / 60), NOW), true);
  assert.equal(isOfferVisible48h(at(48), NOW), false);
  assert.equal(isOfferVisible48h(at(48.5), NOW), false);
  assert.equal(isOfferExpired48h(at(48), NOW), true);
  // Nunca revalidada: referência é a criação.
  assert.equal(isOfferVisible48h({ status: 'PENDING', createdAt: hoursAgo(47 + 59 / 60) }, NOW), true);
  assert.equal(isOfferVisible48h({ status: 'PENDING', createdAt: hoursAgo(48) }, NOW), false);
  // Revalidação oficial renova oferta antiga; ARCHIVED não é "visível ativa".
  assert.equal(isOfferVisible48h({ status: 'PENDING', lastOfficialVerifiedAt: hoursAgo(1), createdAt: hoursAgo(500) }, NOW), true);
  assert.equal(isOfferVisible48h({ status: 'ARCHIVED', createdAt: hoursAgo(1) }, NOW), false);
});

test('J6: filtro de leitura aplicado em seletor, feed, oportunidades e painel', () => {
  assert.match(notExpired48hSql('o'), /interval '48 hours'/);
  assert.match(notExpired48hSql('o'), /source_type IN \('OFFICIAL_API','MANUAL_AFFILIATE_PAGE'\)/);
  const feedSql = buildPublicFeedQueries(parsePublicFeedQuery({})).rowsSql;
  assert.match(feedSql, /interval '48 hours'/);
  assert.match(feedSql, /interval '24 hours'/);
  assert.match(read('lib/autopilot.js'), /notExpired48hSql\('o'\)/);
  assert.match(read('api/radar/opportunities.js'), /notExpired48hSql\('o'\)/);
  assert.match(read('api/radar/autopilot.js'), /notExpired48hSql\('offers'\)/);
  const data = read('api/data.js');
  assert.match(data, /notExpired48hSql\('offers'\)/);
  assert.match(data, /notExpired48hSql\('stale_offer'\)/);
});

test('J6: rechecagem no disparo em block fixo (decisão de Emerson); velho não entrega', () => {
  const stale = { offerId: 'x', offerStatus: 'APPROVED', lastOfficialVerifiedAt: hoursAgo(50), offerCreatedAt: hoursAgo(60) };
  // Block fixo: sem configuração, inválida, off ou observe — tudo bloqueia.
  for (const raw of [undefined, 'qualquer', 'off', 'observe', 'block']) {
    assert.deepEqual(parseDispatchRecheckConfig(raw), { mode: 'block' }, String(raw));
  }
  // Expirado nas 48h: terminal CANCELLED, sem zumbi em RETRY.
  assert.equal(planDispatchRecheck(stale, {}, NOW).action, 'cancel');
  assert.equal(planDispatchRecheck(stale, 'observe', NOW).action, 'cancel');
  assert.equal(planDispatchRecheck(stale, 'off', NOW).action, 'cancel');
  const blocked = planDispatchRecheck(stale, 'block', NOW);
  assert.equal(blocked.action, 'cancel');
  assert.equal(blocked.reason, 'STALE_48H_WITHOUT_OFFICIAL_PRICE');
  // Preço oficial de 30h (não vencido nas 48h, mas >24h): block adia.
  const priceOld = { offerId: 'x', offerStatus: 'APPROVED', lastOfficialVerifiedAt: hoursAgo(30), offerCreatedAt: hoursAgo(40) };
  assert.equal(planDispatchRecheck(priceOld, 'block', NOW).reason, 'OFFICIAL_PRICE_OLDER_THAN_24H');
  // Fresca envia em qualquer modo; mensagem sem oferta nunca bloqueia.
  const fresh = { offerId: 'x', offerStatus: 'APPROVED', lastOfficialVerifiedAt: hoursAgo(1), offerCreatedAt: hoursAgo(40) };
  assert.equal(planDispatchRecheck(fresh, 'block', NOW).action, 'send');
  assert.equal(planDispatchRecheck({}, 'block', NOW).action, 'send');
  // Nunca revalidada: motivo próprio; dentro das 48h aguarda (defer).
  const never = planDispatchRecheck(
    { offerId: 'x', offerStatus: 'APPROVED', offerCreatedAt: hoursAgo(1) }, 'block', NOW);
  assert.equal(never.action, 'defer');
  assert.equal(never.reason, 'NEVER_REVALIDATED_OFFICIAL_PRICE');
  for (const path of ['api/jobs/telegram.js', 'api/jobs/whatsapp-channel.js', 'api/n8n/bridge.js']) {
    const job = read(path);
    assert.match(job, /settleDispatchRecheck/, path);
  }
  assert.match(read('lib/offer-expiry.js'), /DISPATCH_RECHECK_CANCELLED/);
  const toml = read('hatchable.toml');
  assert.match(toml, /name = "radar_dispatch_recheck_stale"[\s\S]{0,120}default = "block"/);
});

test('J10: prontidão confirma presença sem expor segredo nem contato', () => {
  const readiness = read('api/readiness.js');
  // Contato de incidentes: account_security_settings.incident_email, só estado/boolean (núcleo J10).
  assert.match(readiness, /SELECT incident_email AS email FROM account_security_settings/);
  assert.match(readiness, /incidentContact=incidentContactState\(q\[9\]\.rows\[0\]\?\.email\),incident=incidentContact\.ready/);
  assert.match(readiness, /item\('security','Contato de incidentes',incident/);
  // Segredo webhook: config do projeto, critério 32–256 do núcleo J10, nunca na resposta.
  assert.match(readiness, /config\.get\('TELEGRAM_WEBHOOK_SECRET'\)/);
  assert.match(readiness, /isValidTelegramWebhookSecret\(telegramWebhookSecret\)/);
  assert.match(readiness, /telegramIngestionReady=telegram>0&&/);
  const response = readiness.slice(readiness.indexOf('return res.json({'));
  assert.doesNotMatch(response, /telegramWebhookSecret|incident_email|\.email/);
  // Cadastro valida formato do e-mail; segredo declarado opcional no manifesto.
  assert.match(read('api/growth.js'), /entity==='security'/);
  assert.match(read('hatchable.toml'), /name = "TELEGRAM_WEBHOOK_SECRET"\nrequired = false/);
});
