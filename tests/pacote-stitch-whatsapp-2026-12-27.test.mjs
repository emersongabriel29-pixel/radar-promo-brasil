import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  WHATSAPP_CHANNEL_API_URL_CONFIG,
  evaluateWhatsappPilotContainment,
  isDeliverableWhatsappDestination,
  parseWhatsappPilotDestinationIds,
  selectWhatsappDestination,
} from '../lib/whatsapp-destination-core.js';
import { claimStatements, eligiblePublication } from '../lib/delivery.js';
import { planDispatchRecheck } from '../lib/offer-expiry-core.js';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const NOW = new Date('2026-12-27T18:00:00Z');
const hoursAgo = (h) => new Date(NOW.getTime() - h * 3600000).toISOString();
const group = { id: 'g1', platform: 'WHATSAPP', status: 'ACTIVE', external_id: '120363@g.us', category_id: 'cat-gerais', whatsapp_destination_type: 'GROUP' };
const channel = { ...group, id: 'c1', external_id: '120363@newsletter', whatsapp_destination_type: 'CHANNEL' };
const conn = { status: 'ACTIVE', external_id: 'conn-1', group_messaging_supported: true, verified_groups: ['120363@g.us'], last_verified_at: hoursAgo(1) };
const open = { pilotOpen: true, pilotDestinationIds: ['g1', 'c1'] };

test('allowlist: parse de IDs internos, vazia por padrão, inválidos fora', () => {
  assert.deepEqual(parseWhatsappPilotDestinationIds(''), []);
  assert.deepEqual(parseWhatsappPilotDestinationIds(undefined), []);
  assert.deepEqual(parseWhatsappPilotDestinationIds('g1, c1;g1\noutro-2'), ['g1', 'c1', 'outro-2']);
  assert.deepEqual(parseWhatsappPilotDestinationIds('externo@g.us'), []);
});

test('destino válido novo fora da lista não entrega/enfileira (automático)', () => {
  const ctx = { connections: [conn], now: NOW, pilotOpen: true, pilotDestinationIds: ['outro'] };
  assert.equal(isDeliverableWhatsappDestination(group, ctx).reason, 'WHATSAPP_PILOT_DESTINATION_NOT_ALLOWED');
  assert.equal(selectWhatsappDestination([group], { category_id: 'cat-gerais' }, ctx).group, null);
  // Etapa fechada mesmo com destino na lista.
  assert.equal(isDeliverableWhatsappDestination(group,
    { connections: [conn], now: NOW, pilotOpen: false, pilotDestinationIds: ['g1'] }).reason,
  'WHATSAPP_PILOT_NOT_OPEN');
  // Aberto + lista + conexão verificada: entregável (modelo automático).
  assert.equal(isDeliverableWhatsappDestination(group, { connections: [conn], now: NOW, ...open }).deliverable, true);
  assert.equal(isDeliverableWhatsappDestination(channel,
    { now: NOW, channelEnabled: true, channelApiConfigured: true, ...open }).deliverable, true);
  // Comunidade/outros: sem entregador, fora do piloto mesmo na lista.
  assert.equal(isDeliverableWhatsappDestination(
    { ...group, id: 'm1', whatsapp_destination_type: 'COMMUNITY' },
    { connections: [conn], now: NOW, pilotOpen: true, pilotDestinationIds: ['m1'] }).deliverable, false);
});

test('claim de fila preexistente fora da allowlist não é claimável (grupo e canal)', () => {
  const closed = claimStatements('p1', 'a1', null, '$5')[1];
  assert.match(closed.sql, /g\.platform<>'WHATSAPP' OR \(\$5::boolean AND g\.id=ANY\(\$6::text\[\]\)\)/);
  assert.deepEqual(closed.params.slice(4), [false, []]);
  const opened = claimStatements('p1', 'a1', null, null, false, open)[1];
  assert.deepEqual(opened.params.slice(4), [true, ['g1', 'c1']]);
  // Ponte de grupo e entregador de canal passam a contenção ao claim.
  assert.match(read('lib/whatsapp-rotation.js'), /loadWhatsappPilotContainment/);
  assert.match(read('api/jobs/whatsapp-channel.js'), /whatsappPilot: containment/);
  assert.match(read('api/n8n/bridge.js'), /g\.id=ANY\(\$3::text\[\]\)/);
  assert.match(read('api/jobs/whatsapp-channel.js'), /g\.id=ANY\(\$1::text\[\]\)/);
});

test('todas as entradas sob a mesma porta', () => {
  assert.match(read('lib/autopilot.js'), /loadWhatsappPilotContainment/);
  const data = read('api/data.js');
  assert.match(data, /entry:'manual-publication'/);
  assert.match(data, /entry:'put-publication'/);
  assert.match(data, /WHATSAPP_MANUAL_REQUEUE/);
  assert.match(data, /idempotencyKey/);
  const rec = read('lib/recurrences.js');
  assert.match(rec, /entry:'recurrence-activate'/);
  assert.match(rec, /entry:'recurrence-run'/);
  assert.match(read('api/jobs/hourly.js'), /loadWhatsappPilotContainment/);
  assert.match(read('lib/whatsapp-containment.js'), /WHATSAPP_PILOT_REFUSED/);
  assert.match(read('lib/whatsapp-containment.js'), /INSERT INTO activity_log/);
});

test('fronteira 24h consistente e inclusiva (JS e SQL)', () => {
  const at24 = { offerId: 'x', offerStatus: 'APPROVED', lastOfficialVerifiedAt: hoursAgo(24), offerCreatedAt: hoursAgo(30) };
  assert.equal(planDispatchRecheck(at24, 'block', NOW).action, 'send');
  const after24 = { ...at24, lastOfficialVerifiedAt: new Date(NOW.getTime() - 24 * 3600000 - 1).toISOString() };
  assert.equal(planDispatchRecheck(after24, 'block', NOW).action, 'defer');
  // Fronteira inclusiva nas duas fontes confiáveis: oficial >=24h,
  // manual de afiliados >=48h, futuro nunca (<=now()).
  assert.match(eligiblePublication, /ph\.source_type='OFFICIAL_API' AND ph\.verified_at>=now\(\)-interval '24 hours'/);
  assert.match(eligiblePublication, /ph\.source_type='MANUAL_AFFILIATE_PAGE' AND ph\.verified_at>=now\(\)-interval '48 hours'/);
  assert.match(eligiblePublication, /AND ph\.verified_at<=now\(\)/);
  assert.doesNotMatch(eligiblePublication, /DAILY_SNAPSHOT/);
  for (const f of ['lib/autopilot.js', 'api/data.js', 'api/batches.js', 'lib/public-offers-feed.js']) {
    assert.doesNotMatch(read(f), /verified_at>now\(\)-interval '24 hours'/, f);
  }
  // Conexão de grupo: exatamente 24h ainda verificada; futuro não.
  assert.equal(isDeliverableWhatsappDestination(group,
    { connections: [{ ...conn, last_verified_at: hoursAgo(24) }], now: NOW, ...open }).deliverable, true);
  assert.equal(isDeliverableWhatsappDestination(group,
    { connections: [{ ...conn, last_verified_at: hoursAgo(-1) }], now: NOW, ...open }).deliverable, false);
});

test('RETRY terminal sem zumbi: cancela sem caminho, adia com caminho', () => {
  const base = { offerId: 'x', offerStatus: 'APPROVED', offerCreatedAt: hoursAgo(10) };
  assert.equal(planDispatchRecheck({ contentType: 'PROMOTION' }, 'block', NOW).reason, 'PROMOTION_WITHOUT_OFFER');
  assert.equal(planDispatchRecheck({ contentType: 'MESSAGE' }, 'block', NOW).action, 'send');
  assert.equal(planDispatchRecheck({ ...base, offerExists: false }, 'block', NOW).action, 'cancel');
  assert.equal(planDispatchRecheck({ ...base, offerStatus: 'ARCHIVED', lastOfficialVerifiedAt: hoursAgo(1) }, 'block', NOW).reason, 'OFFER_ARCHIVED');
  assert.equal(planDispatchRecheck({ ...base, offerStatus: 'REJECTED', lastOfficialVerifiedAt: hoursAgo(1) }, 'block', NOW).reason, 'OFFER_REJECTED');
  assert.equal(planDispatchRecheck({ ...base, offerCreatedAt: hoursAgo(49) }, 'block', NOW).reason, 'NEVER_REVALIDATED_EXPIRED_48H');
  assert.equal(planDispatchRecheck(base, 'block', NOW).reason, 'NEVER_REVALIDATED_OFFICIAL_PRICE');
  const diverged = planDispatchRecheck({ ...base, lastOfficialVerifiedAt: hoursAgo(30),
    latestOfficialVerifiedAt: hoursAgo(1), latestOfficialPriceMatches: false }, 'block', NOW);
  assert.equal(diverged.action, 'cancel');
  assert.equal(diverged.reason, 'OFFICIAL_PRICE_DIVERGED_NO_PATH');
  const waiting = planDispatchRecheck({ ...base, lastOfficialVerifiedAt: hoursAgo(30),
    latestOfficialVerifiedAt: hoursAgo(30), latestOfficialPriceMatches: true }, 'block', NOW);
  assert.equal(waiting.action, 'defer');
});

test('DISPATCHING grupo recheca; disparo barrado com backfill e contadores', () => {
  const bridge = read('api/n8n/bridge.js');
  assert.match(bridge, /settleDispatchRecheck/);
  assert.match(bridge, /deferred,cancelled/);
  const telegram = read('api/jobs/telegram.js');
  assert.match(telegram, /countersBefore/);
  assert.match(telegram, /countersAfter/);
  assert.match(telegram, /pool\.splice/);
  const channelJob = read('api/jobs/whatsapp-channel.js');
  assert.match(channelJob, /countersBefore/);
  assert.match(channelJob, /countersAfter/);
  assert.match(channelJob, /filterByDestinationDayCap/);
  assert.match(read('lib/offer-expiry.js'), /status='CANCELLED'/);
});

test('canal hoje fechado, case da URL corrigido, share sem instrução WhatsApp', () => {
  assert.equal(WHATSAPP_CHANNEL_API_URL_CONFIG, 'whatsapp_channel_api_url');
  for (const f of ['lib/autopilot.js', 'api/data.js', 'lib/recurrences.js', 'lib/whatsapp-containment.js']) {
    assert.doesNotMatch(read(f), /readConfig\('WHATSAPP_CHANNEL_API_URL'\)|read\('WHATSAPP_CHANNEL_API_URL'\)/, f);
  }
  const toml = read('hatchable.toml');
  assert.match(toml, /name = "radar_whatsapp_channel_enabled"[\s\S]{0,120}default = "false"/);
  assert.match(toml, /# path = "\/api\/jobs\/whatsapp-channel"/);
  const panel = read('public/radar.js');
  assert.doesNotMatch(panel, /Anexe a imagem ao WhatsApp/);
  assert.match(panel, /compartilhamento nativo não entrega neste destino/);
  assert.match(panel, /contenção piloto/);
  assert.equal(evaluateWhatsappPilotContainment({ platform: 'TELEGRAM' }).allowed, true);
});
