// Frente A da correção de bloqueios (2026-12-26): piloto seguro Telegram,
// WhatsApp GROUP × CHANNEL alinhados e Shopee com teto + anti-repetição.
// Nenhum teste envia mensagem real, religa coleta/publicação ou gasta.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fingerprint } from '../lib/automation.js';
import {
  DEFAULT_PILOT,
  filterByDestinationDayCap,
  parsePilotConfig,
  pilotTurnLimit,
  planFirstRound,
  planPilotArm,
} from '../lib/pilot-core.js';
import { isDeliverableWhatsappDestination, selectWhatsappDestination } from '../lib/whatsapp-destination-core.js';
import { parseShopeeImportConfig, planShopeeImport } from '../lib/shopee-import-core.js';
import { planEnqueue } from '../lib/queue-core.js';

const read = (path) => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');

// --- 1. Auto-armamento Telegram / modo piloto seguro -----------------------

test('piloto é o padrão seguro; live exige opt-in explícito', () => {
  assert.equal(parsePilotConfig().mode, 'pilot');
  assert.equal(parsePilotConfig({ mode: 'qualquer' }).mode, 'pilot');
  assert.equal(parsePilotConfig({ mode: 'live' }).mode, 'live');
  assert.equal(parsePilotConfig({ mode: 'dry_run' }).mode, 'dry-run');
  assert.equal(DEFAULT_PILOT.maxPerTurn, 2);
  assert.equal(DEFAULT_PILOT.maxPerDestinationDay, 2);
});

test('com next_turn_at vencido, a primeira rodada não agenda 14 entregas em 1s', () => {
  const now = new Date('2026-12-26T15:00:00-03:00');
  const stale = new Date('2026-12-03T00:00:00-03:00'); // vencido na auditoria
  const plan = planFirstRound({ now, nextTurnAt: stale, queued: 56, batchSize: 14 });
  assert.equal(plan.mode, 'pilot');
  assert.equal(plan.deliveriesWithinOneSecond, 0, 'nenhuma entrega agenda em ~1s');
  assert.ok(plan.armDelayMs >= 15 * 60000, 'armamento espaçado pelo mínimo do piloto');
  assert.equal(plan.deliveriesThisTurn, 2, 'turno limitado ao teto do piloto, não 14');
  assert.equal(plan.maxPerDestinationDay, 2);
  assert.ok(plan.messageSpacingSeconds >= 10);
});

test('dry-run não arma nem entrega; live restaura o ritmo anterior', () => {
  const now = new Date('2026-12-26T15:00:00-03:00');
  const stale = new Date('2026-12-03T00:00:00-03:00');
  const dry = planFirstRound({ now, nextTurnAt: stale, queued: 56, batchSize: 14, pilot: { mode: 'dry-run' } });
  assert.equal(dry.armAt, null);
  assert.equal(dry.deliveriesThisTurn, 0);
  assert.equal(pilotTurnLimit(14, { mode: 'dry-run' }), 0);
  const live = planFirstRound({ now, nextTurnAt: stale, queued: 56, batchSize: 14, pilot: { mode: 'live' } });
  assert.equal(live.deliveriesThisTurn, 14);
  assert.equal(pilotTurnLimit(14, { mode: 'live' }), 14);
  assert.equal(pilotTurnLimit(14), 2, 'padrão piloto corta o batch de 14 para 2');
});

test('armamento do piloto respeita next_turn_at futuro e o espaçamento mínimo', () => {
  const now = new Date('2026-12-26T15:00:00-03:00');
  const future = new Date('2026-12-26T16:00:00-03:00');
  assert.equal(planPilotArm({ now, nextTurnAt: future }).armAt.getTime(), future.getTime());
  const soon = new Date('2026-12-26T15:01:00-03:00');
  assert.ok(planPilotArm({ now, nextTurnAt: soon }).armAt.getTime() >= now.getTime() + 15 * 60000);
  const custom = planPilotArm({ now, nextTurnAt: null, pilot: { minArmDelayMinutes: 30 } });
  assert.equal(custom.armAt.getTime(), now.getTime() + 30 * 60000);
});

test('teto por destino/dia do piloto filtra destino saturado e o excedente do turno', () => {
  const rows = [
    { id: '1', group_id: 'geral' }, { id: '2', group_id: 'geral' },
    { id: '3', group_id: 'geral' }, { id: '4', group_id: 'casa' },
  ];
  // geral já entregou 1 hoje: só cabe mais 1 (cap 2); casa entra.
  assert.deepEqual(filterByDestinationDayCap(rows, { geral: 1 }).map((r) => r.id), ['1', '4']);
  assert.deepEqual(filterByDestinationDayCap(rows, { geral: 2 }).map((r) => r.id), ['4']);
  assert.equal(filterByDestinationDayCap(rows, { geral: 99 }, { mode: 'live' }).length, 4);
});

test('contrato: autopilot e entregador usam o piloto; rajada now+1s fora do live não existe', () => {
  const autopilot = read('lib/autopilot.js');
  assert.match(autopilot, /planPilotArm/);
  assert.doesNotMatch(autopilot, /Math\.max\(Date\.now\(\)\+1000/);
  assert.match(autopilot, /pilot\.mode === 'dry-run'/);
  const telegram = read('api/jobs/telegram.js');
  assert.match(telegram, /pilotTurnLimit\(settings\.batch_size,pilot\)/);
  assert.match(telegram, /filterByDestinationDayCap/);
  assert.match(telegram, /dryRun:true,sideEffects:false/);
  const toml = read('hatchable.toml');
  assert.match(toml, /name = "radar_pilot_mode"[\s\S]*?default = "pilot"/);
  // Coleta/publicação continuam desligadas: nenhum cron novo ativo.
  const activeCrons = toml.split('\n').filter((line) => line.startsWith('path = "/api/jobs/'));
  assert.deepEqual(activeCrons.sort(), ['path = "/api/jobs/offer-expiry-48h"', 'path = "/api/jobs/price-history-snapshot"']);
});

// --- 4. WhatsApp GROUP × CHANNEL -------------------------------------------

const now = new Date('2026-12-26T15:00:00-03:00');
const group = { id: 'g1', platform: 'WHATSAPP', status: 'ACTIVE', external_id: '120363@g.us', category_id: 'cat-gerais', whatsapp_destination_type: 'GROUP' };
const channel = { id: 'c1', platform: 'WHATSAPP', status: 'ACTIVE', external_id: '120363@newsletter', category_id: 'cat-gerais', whatsapp_destination_type: 'CHANNEL' };
const verifiedConnection = {
  status: 'ACTIVE', external_id: 'conn-1', group_messaging_supported: true,
  verified_groups: ['120363@g.us'], last_verified_at: '2026-12-26T10:00:00-03:00',
};

test('GROUP só é entregável com conexão verificada ≤24h (mesmo predicado do claim)', () => {
  assert.equal(isDeliverableWhatsappDestination(group, { connections: [verifiedConnection], now, pilotOpen: true, pilotDestinationIds: ['g1'] }).deliverable, true);
  assert.equal(isDeliverableWhatsappDestination(group, { connections: [], now, pilotOpen: true, pilotDestinationIds: ['g1','c1'] }).reason, 'GROUP_WITHOUT_VERIFIED_CONNECTION');
  const stale = { ...verifiedConnection, last_verified_at: '2026-12-24T10:00:00-03:00' };
  assert.equal(isDeliverableWhatsappDestination(group, { connections: [stale], now, pilotOpen: true, pilotDestinationIds: ['g1'] }).deliverable, false);
  const otherGroup = { ...verifiedConnection, verified_groups: ['outro@g.us'] };
  assert.equal(isDeliverableWhatsappDestination(group, { connections: [otherGroup], now, pilotOpen: true, pilotDestinationIds: ['g1'] }).deliverable, false);
});

test('CHANNEL só é entregável com flag ligado e API configurada; COMMUNITY nunca', () => {
  assert.equal(isDeliverableWhatsappDestination(channel, { now, pilotOpen: true, pilotDestinationIds: ['c1'] }).reason, 'CHANNEL_NOT_ENABLED');
  assert.equal(isDeliverableWhatsappDestination(channel, { now, channelEnabled: true, pilotOpen: true, pilotDestinationIds: ['c1'] }).reason, 'CHANNEL_API_NOT_CONFIGURED');
  assert.equal(isDeliverableWhatsappDestination(channel, { now, channelEnabled: true, channelApiConfigured: true, pilotOpen: true, pilotDestinationIds: ['c1','m1'] }).deliverable, true);
  const community = { ...channel, id: 'm1', whatsapp_destination_type: 'COMMUNITY' };
  assert.equal(isDeliverableWhatsappDestination(community, { now, channelEnabled: true, channelApiConfigured: true, pilotOpen: true, pilotDestinationIds: ['c1','m1'] }).deliverable, false);
});

test('sem destino válido, WhatsApp fica fora da fila e não ocupa o freio', () => {
  const offer = { category_id: 'cat-gerais' };
  const selection = selectWhatsappDestination([group, channel], offer, { connections: [], now, pilotOpen: true, pilotDestinationIds: ['g1','c1'] });
  assert.equal(selection.group, null);
  // Produtor sem candidato WhatsApp: o plano do freio só tem o Telegram.
  const candidates = [{ offer_id: 'o1', group_id: 'telegram-geral', idempotency_key: 'k1', priority: 50, tier: 0 }];
  const plan = planEnqueue(candidates, {}, 0, { perDestination: 56, total: 672 });
  assert.equal(plan.totalDepthAfter, 1);
  assert.equal(plan.depthsAfter['g1'] ?? 0, 0);
  assert.equal(plan.depthsAfter['c1'] ?? 0, 0);
  // Com conexão verificada, o GROUP volta a ser selecionável.
  const ok = selectWhatsappDestination([group, channel], offer, { connections: [verifiedConnection], now, pilotOpen: true, pilotDestinationIds: ['g1'] });
  assert.equal(ok.group.id, 'g1');
  assert.equal(ok.type, 'GROUP');
});

test('contrato: produtor, entregador de canal, manual e recorrência usam a mesma regra', () => {
  const autopilot = read('lib/autopilot.js');
  assert.match(autopilot, /selectWhatsappDestination/);
  assert.doesNotMatch(autopilot, /whatsapp_destination_type='GROUP'/);
  const channelJob = read('api/jobs/whatsapp-channel.js');
  assert.match(channelJob, /loadWhatsappChannelReady/);
  assert.match(channelJob, /loadWhatsappPilotContainment/);
  assert.match(channelJob, /pilotTurnLimit\(14, pilot\)/);
  assert.match(read('api/data.js'), /whatsappDestinationBlock/);
  assert.match(read('lib/recurrences.js'), /loadWhatsappChannelReady/);
  const toml = read('hatchable.toml');
  assert.match(toml, /name = "radar_whatsapp_channel_enabled"[\s\S]*?default = "false"/);
  assert.match(toml, /# path = "\/api\/jobs\/whatsapp-channel"/, 'cron do canal só como template comentado');
});

// --- 5. Shopee: teto por rodada + anti-repetição multi-dia ------------------

test('teto Shopee configurável por rodada adia o excedente sem descartar', () => {
  assert.equal(parseShopeeImportConfig().maxPerRound, 10);
  assert.equal(parseShopeeImportConfig({ maxPerRound: '3' }).maxPerRound, 3);
  assert.equal(parseShopeeImportConfig({ maxPerRound: 'lixo' }).maxPerRound, 10);
  const candidates = Array.from({ length: 25 }, (_, i) => ({ fp: 'fp-' + i, id: String(i) }));
  const plan = planShopeeImport(candidates, { maxPerRound: 10 });
  assert.equal(plan.accepted.length, 10);
  assert.equal(plan.deferred.length, 15, 'excedente adiado para a próxima rodada');
  assert.equal(plan.accepted[0].id, '0', 'ordem de ranking preservada');
  const dup = planShopeeImport([{ fp: 'a' }, { fp: 'a' }, { fp: 'b' }], { maxPerRound: 10 });
  assert.equal(dup.accepted.length, 2);
  assert.equal(dup.duplicatesInRound, 1);
});

test('fingerprint Shopee estável entre dias; demais fontes mantêm o dia', async () => {
  const input = { source: 'SHOPEE', externalId: '123', productUrl: 'https://shopee.com.br/item/1/123', title: 'Produto', sellerId: 'shop-1', variant: '' };
  const stable1 = await fingerprint(input, { stableAcrossDays: true });
  const stable2 = await fingerprint({ ...input, currentPrice: 9999 }, { stableAcrossDays: true });
  assert.equal(stable1, stable2, 'mesmo produto/loja = mesma identidade em qualquer dia/preço');
  const daily = await fingerprint(input);
  assert.notEqual(stable1, daily, 'identidade estável difere da identidade com dia');
  const otherSeller = await fingerprint({ ...input, sellerId: 'shop-2' }, { stableAcrossDays: true });
  assert.notEqual(stable1, otherSeller, 'loja diferente não é fundida');
});

test('contrato: job e importação manual Shopee usam teto + fingerprint estável + revalidação oficial', () => {
  const job = read('api/jobs/shopee.js');
  assert.match(job, /planShopeeImport\(candidates, shopeeImport\)/);
  assert.match(job, /stableAcrossDays:true/);
  assert.match(job, /LIMIT \$2/);
  // Revalidação na oferta existente, sem oferta nova e sem tocar REJECTED.
  assert.match(job, /UPDATE offers SET current_price=\$1,original_price=NULL/);
  assert.match(job, /'OFFICIAL_API'/);
  assert.match(job, /DUPLICATE_MERGED/);
  const manual = read('api/integrations/shopee.js');
  assert.match(manual, /stableAcrossDays:true/);
  assert.match(manual, /SHOPEE_MAX_PER_ROUND_CONFIG/);
  assert.match(read('hatchable.toml'), /name = "radar_shopee_max_per_round"[\s\S]*?default = "10"/);
});
