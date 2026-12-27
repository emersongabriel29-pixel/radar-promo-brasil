// Fila de publicações: timeout, freio e alerta (Emerson, 2026-12-25).
// Testes puros do núcleo + contratos do SQL/código (sem banco, sem envio).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_QUEUE_LIMITS,
  candidateTier,
  claimWindowSize,
  evaluateWatchdog,
  parseQueueLimits,
  planEnqueue,
  selectClaimCandidates,
} from '../lib/queue-core.js';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const NOW = new Date('2026-12-25T22:00:00Z');
const cand = (id, group, extra = {}) => ({
  offer_id: 'offer-' + id, group_id: group, priority: 50, tier: 2,
  idempotency_key: `radar:offer-${id}:${group}:2026-12-25`,
  offerCreatedAt: '2026-12-25T20:00:00Z', ...extra,
});

test('limites padrão derivam da capacidade do entregador, sem 5/dia nem cooldown 2h', () => {
  assert.equal(DEFAULT_QUEUE_LIMITS.perDestination, 56); // 4 turnos × 14
  assert.equal(DEFAULT_QUEUE_LIMITS.total, 672); // ~670/dia observados
  assert.deepEqual(parseQueueLimits({}), DEFAULT_QUEUE_LIMITS);
  assert.deepEqual(parseQueueLimits({ perDestination: 'x', total: -1, stallMinutes: 0 }), DEFAULT_QUEUE_LIMITS);
  assert.equal(parseQueueLimits({ perDestination: 10, total: 5 }).total, 10);
  const core = read('lib/queue-core.js') + read('lib/autopilot.js') + read('lib/queue-health.js');
  assert.doesNotMatch(core, /dailyLimit|perDay\s*[:=]\s*5|cooldownMinutes\s*[:=]\s*120/);
});

test('freio: fila cheia no destino não enfileira e registra motivo', () => {
  const plan = planEnqueue([cand(1, 'g1'), cand(2, 'g1'), cand(3, 'g2')],
    { g1: 56, g2: 0 }, 56, DEFAULT_QUEUE_LIMITS);
  assert.equal(plan.accepted.length, 1);
  assert.equal(plan.accepted[0].group_id, 'g2');
  assert.equal(plan.blockedByCapacity, 2);
  assert.equal(plan.byReason.QUEUE_FULL_DESTINATION, 2);
  assert.equal(plan.blocked[0].blockedReason, 'QUEUE_FULL_DESTINATION');
});

test('freio: teto total bloqueia mesmo com destino livre', () => {
  const plan = planEnqueue([cand(1, 'g1')], { g1: 0 }, 672, DEFAULT_QUEUE_LIMITS);
  assert.equal(plan.accepted.length, 0);
  assert.equal(plan.byReason.QUEUE_FULL_TOTAL, 1);
});

test('freio: prioriza preço oficial ≤24h, depois ranking composto e oferta mais antiga (desempate consistente com seletor/claim, 2026-12-27)', () => {
  const stale = cand(1, 'g1', { tier: 2, priority: 99, offerCreatedAt: '2026-12-25T21:00:00Z' });
  const validOld = cand(2, 'g1', { tier: 0, priority: 10, offerCreatedAt: '2026-12-25T10:00:00Z' });
  const validNew = cand(3, 'g1', { tier: 0, priority: 10, offerCreatedAt: '2026-12-25T21:30:00Z' });
  const plan = planEnqueue([stale, validOld, validNew], { g1: 54 }, 54,
    { perDestination: 56, total: 672, stallMinutes: 120 });
  assert.deepEqual(plan.accepted.map((x) => x.offer_id), ['offer-2', 'offer-3']);
  assert.equal(plan.blocked[0].offer_id, 'offer-1');
});

test('tier (modelo automático): só preço oficial ≤24h decide; sem tier aguardando humano', () => {
  assert.equal(candidateTier({ offerStatus: 'APPROVED', officialVerifiedAt: '2026-12-25T21:00:00Z' }, NOW), 0);
  assert.equal(candidateTier({ offerStatus: 'PENDING', officialVerifiedAt: '2026-12-25T21:00:00Z' }, NOW), 0);
  assert.equal(candidateTier({ offerStatus: 'NEEDS_REVIEW', officialVerifiedAt: '2026-12-25T21:00:00Z' }, NOW), 0);
  assert.equal(candidateTier({ offerStatus: 'APPROVED', officialVerifiedAt: '2026-12-24T21:00:00Z' }, NOW), 1);
  assert.equal(candidateTier({ offerStatus: 'PENDING', officialVerifiedAt: null }, NOW), 1);
});

test('freio é idempotente e deduplica por chave oferta+destino', () => {
  const input = [cand(1, 'g1'), cand(1, 'g1'), cand(2, 'g1')];
  const a = planEnqueue(input, {}, 0, DEFAULT_QUEUE_LIMITS);
  const b = planEnqueue(input, {}, 0, DEFAULT_QUEUE_LIMITS);
  assert.equal(a.accepted.length, 2);
  assert.equal(a.blockedDuplicates, 1);
  assert.deepEqual(a.accepted.map((x) => x.idempotency_key), b.accepted.map((x) => x.idempotency_key));
});

test('claim em fila grande simulada: janela limitada, lote certo, idempotente', () => {
  const rows = Array.from({ length: 50000 }, (_, i) => ({
    id: 'pub-' + i, priority: i % 100, score: (i * 7) % 100,
    createdAt: new Date(NOW.getTime() - i * 1000).toISOString(),
  }));
  const started = Date.now();
  const picked = selectClaimCandidates(rows, 14);
  assert.ok(Date.now() - started < 2000, 'seleção não pode travar em fila grande');
  assert.equal(picked.length, 14);
  assert.equal(new Set(picked.map((x) => x.id)).size, 14);
  assert.deepEqual(selectClaimCandidates(rows, 14).map((x) => x.id), picked.map((x) => x.id));
  assert.equal(claimWindowSize(14), 200);
  assert.equal(claimWindowSize(100), 800);
  assert.ok(claimWindowSize(100) <= 1000);
});

test('alerta: elegível parado sem entrega alerta; vazio não alerta; recente não alerta', () => {
  const stalled = evaluateWatchdog({
    eligibleDepth: 10, oldestEligibleAt: '2026-12-25T18:00:00Z',
    lastConfirmedDeliveryAt: '2026-12-25T17:00:00Z', schedulerEnabled: true, now: NOW,
  });
  assert.equal(stalled.state, 'ALERT');
  assert.ok(stalled.reasons.includes('ELIGIBLE_QUEUE_STALLED'));

  const empty = evaluateWatchdog({
    eligibleDepth: 0, oldestEligibleAt: null,
    lastConfirmedDeliveryAt: '2026-11-08T00:00:00Z', schedulerEnabled: false, now: NOW,
  });
  assert.equal(empty.state, 'IDLE');
  assert.equal(empty.alert, false);

  const fresh = evaluateWatchdog({
    eligibleDepth: 3, oldestEligibleAt: '2026-12-25T21:30:00Z',
    lastConfirmedDeliveryAt: null, schedulerEnabled: true, now: NOW,
  });
  assert.equal(fresh.state, 'HEALTHY');
  assert.equal(fresh.alert, false);

  const disabled = evaluateWatchdog({
    eligibleDepth: 5, oldestEligibleAt: '2026-12-25T10:00:00Z',
    lastConfirmedDeliveryAt: null, schedulerEnabled: false, now: NOW,
  });
  assert.equal(disabled.state, 'ALERT');
  assert.ok(disabled.reasons.includes('SCHEDULER_DISABLED_WITH_ELIGIBLE_QUEUE'));
  assert.ok(disabled.reasons.includes('NO_CONFIRMED_DELIVERY'));
});

test('contrato timeout: candidatos em janela limitada, sem DISTINCT/varredura da fila toda', () => {
  const telegram = read('api/jobs/telegram.js');
  assert.match(telegram, /window_rows/);
  assert.match(telegram, /claimWindowSize/);
  assert.match(telegram, /FOR UPDATE SKIP LOCKED/);
  assert.match(telegram, /candidateDetails/);
  const autopilot = read('lib/autopilot.js');
  assert.doesNotMatch(autopilot, /SELECT DISTINCT offer_id FROM publications WHERE account_id=\$1"/);
  assert.match(autopilot, /offer_id=ANY\(\$2::text\[\]\)/);
  assert.doesNotMatch(autopilot, /SELECT \* FROM offers/);
});

test('contrato freio: todos os enfileiradores respeitam a profundidade', () => {
  const autopilot = read('lib/autopilot.js');
  assert.match(autopilot, /planEnqueue/);
  assert.match(autopilot, /rn_group<=\$3/);
  assert.match(autopilot, /rn_total<=\$4/);
  assert.doesNotMatch(autopilot, /blockedByCapacity:0/);
  assert.match(read('api/data.js'), /checkEnqueueCapacity/);
  assert.match(read('api/batches.js'), /checkEnqueueCapacity/);
  assert.match(read('api/batches.js'), /blockedByCapacity/);
  assert.match(read('lib/recurrences.js'), /loadQueueLimits/);
});

test('contrato alerta: readiness expõe queueHealth e watchdog roda sem envio externo', () => {
  assert.match(read('api/readiness.js'), /queueHealth/);
  assert.match(read('api/readiness.js'), /getQueueHealth/);
  assert.match(read('api/jobs/offer-expiry-48h.js'), /runQueueWatchdog/);
  const health = read('lib/queue-health.js');
  assert.match(health, /lastConfirmedDeliveryAt/);
  assert.match(health, /oldestEligibleAt/);
  assert.doesNotMatch(health, /sendTelegram|sendWhatsApp|fetch\(/);
});

test('migration 071 só cria índices (sem tabela nova) e configs existem', () => {
  const migration = read('migrations/071_queue_timeout_backpressure_watchdog.sql');
  assert.doesNotMatch(migration, /CREATE TABLE/i);
  assert.equal((migration.match(/CREATE INDEX IF NOT EXISTS/g) || []).length, 4);
  const toml = read('hatchable.toml');
  for (const key of ['radar_queue_max_depth_per_destination', 'radar_queue_max_depth_total', 'radar_queue_watchdog_stall_minutes']) {
    assert.match(toml, new RegExp(key));
  }
  // Nenhum cron de coleta/entrega religado: só snapshot + expiração 48h ativos.
  const activeCrons = [...toml.matchAll(/^\[\[cron\]\]\npath = "([^"]+)"/gm)].map((m) => m[1]);
  assert.deepEqual(activeCrons.sort(), ['/api/jobs/offer-expiry-48h', '/api/jobs/price-history-snapshot']);
});
