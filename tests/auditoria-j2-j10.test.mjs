import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deliveryBackoffSeconds } from '../lib/delivery-retry.js';
import { isOfferExpired48h } from '../lib/offer-expiry-core.js';
import { isGroupConnectionUsable } from '../lib/whatsapp-destination-core.js';
import { buildPublicFeedQueries, parsePublicFeedQuery } from '../lib/public-offers-feed.js';
import { assertSchedulerNowRecord, buildSchedulerNowRecord, formatSchedulerNowLog } from '../lib/scheduler-now-core.js';
import { filterByDestinationDayCap, pilotTurnLimit } from '../lib/pilot-core.js';

const read = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

test('J6 fronteira 48h00 expira igual ao SQL', () => {
  const now = new Date('2026-12-27T12:00:00Z');
  const ref = new Date(now.getTime() - 48 * 3600e3).toISOString();
  assert.equal(isOfferExpired48h({ status: 'APPROVED', lastOfficialVerifiedAt: ref }, now), true);
});

test('J3 retry_after tem teto de 6h', () => {
  assert.equal(deliveryBackoffSeconds(0, 2147483647), 21600);
  assert.equal(deliveryBackoffSeconds(0, 3600), 3600);
});

test('J5 diagnóstico WhatsApp no futuro não é utilizável', () => {
  const now = new Date('2026-12-27T12:00:00Z');
  const conn = { status: 'ACTIVE', external_id: 'x', group_messaging_supported: true, verified_groups: ['g'], last_verified_at: new Date(now.getTime() + 3600e3).toISOString() };
  assert.equal(isGroupConnectionUsable(conn, 'g', now), false);
});

test('J4 feed exige https e preço positivo, original nulo consistente', () => {
  const sql = buildPublicFeedQueries(parsePublicFeedQuery({})).rowsSql;
  assert.match(sql, /current_price>0/);
  assert.match(sql, /affiliate_url LIKE 'https:\/\/%'/);
  assert.match(sql, /original_price IS NOT DISTINCT FROM/);
});

test('J7 exceções pedem confirmação e manual é guardado', () => {
  const panel = read('public/radar.js');
  for (const fn of ['askRadarAssistant', 'reviewOfferImage', 'runAiCurator', 'captureMonitor']) {
    const start = panel.indexOf('async function ' + fn);
    assert.ok(start >= 0 && panel.slice(start, start + 220).includes('confirmAction'), fn);
  }
  const data = read('api/data.js');
  assert.match(data, /manual:'\+offerId/);
  assert.match(data, /Grupo WhatsApp sem conexão verificada/);
  assert.match(read('api/batches.js'), /const candidates=group\.offers/);
  assert.match(read('lib/autopilot.js'), /APPROVED órfã/);
});

test('J7 scheduler.now registra quem/quando e os tetos do piloto vigentes', () => {
  const now = new Date('2026-12-27T21:00:00Z');
  const record = buildSchedulerNowRecord({
    route: '/api/jobs/telegram', origin: 'manual-publication',
    accountId: 'acc-1', memberId: 'member-1', groupId: 'grp-1', offerId: 'off-1', now,
  });
  assert.equal(record.accountId, 'acc-1');
  assert.equal(record.memberId, 'member-1');
  assert.equal(record.requestedAt, '2026-12-27T21:00:00.000Z');
  assert.equal(record.origin, 'manual-publication');
  // Padrão seguro do piloto provado no registro: 2/turno, 2/destino/dia.
  assert.deepEqual(
    { mode: record.pilot.mode, maxPerTurn: record.pilot.maxPerTurn, maxPerDestinationDay: record.pilot.maxPerDestinationDay },
    { mode: 'pilot', maxPerTurn: 2, maxPerDestinationDay: 2 },
  );
  // Fura a janela de observação, nunca os tetos (aplicados no job).
  assert.equal(record.bypassesPilotObservationWindow, true);
  assert.equal(record.pilot.capsApplyToTelegramDelivery, true);
  assert.match(formatSchedulerNowLog(record), /^\[scheduler\.now\] \{.*"maxPerTurn":2.*"maxPerDestinationDay":2/);
  // Configuração explícita do dono aparece como vigente no registro.
  const live = buildSchedulerNowRecord({ route: '/api/jobs/social', origin: 'social-approve-retry', accountId: 'acc-1', socialPostId: 'post-1', pilot: { mode: 'live' }, now });
  assert.equal(live.pilot.mode, 'live');
  assert.equal(live.bypassesPilotObservationWindow, false);
  assert.equal(live.pilot.capsApplyToTelegramDelivery, false);
});

test('J7 scheduler.now sem origem/quem ou com rota trocada falha fechado', () => {
  assert.throws(() => buildSchedulerNowRecord({ route: '/api/jobs/telegram', origin: 'desconhecida', accountId: 'acc-1' }), /sem origem registrada/);
  assert.throws(() => buildSchedulerNowRecord({ route: '/api/jobs/social', origin: 'batch-send', accountId: 'acc-1' }), /rota incompatível/);
  assert.throws(() => buildSchedulerNowRecord({ route: '/api/jobs/telegram', origin: 'batch-send', accountId: '' }), /sem conta/);
  assert.throws(() => assertSchedulerNowRecord({ event: 'scheduler.now', origin: 'batch-send', route: '/api/jobs/telegram', accountId: 'acc-1', requestedAt: '2026-12-27T21:00:00Z', pilot: { mode: 'pilot' } }), /incompleto/);
});

test('J7 tetos do piloto seguram o turno mesmo com scheduler.now imediato', () => {
  // O job roda já (scheduler.now), mas a entrega do turno continua ≤2 e
  // cada destino ≤2/dia: pedido imediato não vira rajada.
  assert.equal(pilotTurnLimit(14), 2);
  const rows = Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i, group_id: 'grp-1' }));
  assert.equal(filterByDestinationDayCap(rows, { 'grp-1': 0 }).length, 2);
  assert.equal(filterByDestinationDayCap(rows, { 'grp-1': 2 }).length, 0);
});

test('J7 nenhum scheduler.now manual fora do registro', () => {
  for (const [file, origin] of [
    ['api/data.js', 'manual-publication'],
    ['api/batches.js', 'batch-send'],
    ['api/social/autopilot.js', 'social-settings-activate'],
    ['api/social/autopilot.js', 'social-approve-retry'],
  ]) {
    const source = read(file);
    assert.ok(source.includes("origin:'" + origin + "'"), file + ' ' + origin);
    assert.doesNotMatch(source, /await scheduler\.now\(/, file);
  }
  const helper = read('lib/scheduler-now.js');
  assert.match(helper, /activity_log/);
  assert.match(helper, /formatSchedulerNowLog/);
  assert.match(helper, /payload: \{ schedulerNow: record \}/);
});
