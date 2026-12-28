import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planAutoApproval, isOfficialPriceFresh, AUTO_APPROVAL_MARKER } from '../lib/auto-selection.js';
import { planEnqueue, orderWithSoftDiversity, DEFAULT_QUEUE_LIMITS } from '../lib/queue-core.js';
import { classifyTelegramDeliveryError, truncateTelegramHtml, TELEGRAM_MAX_ATTEMPTS } from '../lib/telegram-core.js';

// Modelo AUTOMÁTICO (decisão de Emerson, 2026-12-26), substituindo a trava
// de aprovação humana da Fase 1: envio automático, sem avaliação humana;
// avaliação só na saída da API pelo ranking composto existente, aprovação
// automática só até encher o freio (56/destino, 672 total), quem não cabe
// fica PENDING reranqueando e expira em 48h. Gates factuais + preço
// oficial ≤24h + teto IA R$ 0 mantidos; humano vira override.
const read = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const autopilot = read('lib/autopilot.js');
const aliReview = read('api/jobs/aliexpress-review.js');
const extensionJob = read('api/jobs/extension-autopublish.js');
const ingestion = read('lib/ingestion.js');

test('ranking composto decide a ENTRADA na fila (não só a saída)', () => {
  assert.match(autopilot, /publicationPrioritySql\('p','o','d'\)/);
  assert.match(autopilot, /discoveryPriorityJoin\('o','d'\)/);
  // J2 (2026-12-27): prioridade efetiva com aging do PENDING e desempate
  // pela oferta mais antiga (antes: mais recente = starvation).
  // Mais vendidas primeiro (Emerson, 2026-12-27 22:54), sem limiar fixo:
  // vendas (desconhecido = neutro 99) antes do score+aging; comissão no fim.
  assert.match(autopilot, /ORDER BY \$\{salesOrderSql\('d'\)\} DESC, \(\$\{publicationPrioritySql\('p','o','d'\)\} \+ \$\{pendingAgingBonusSql\('o'\)\}\) DESC, ph\.verified_at DESC NULLS LAST, o\.created_at ASC, d\.commission_rate DESC NULLS LAST, o\.id ASC LIMIT \$3 OFFSET \$5/);
  assert.match(autopilot, /priority: item\.priority/);
  assert.doesNotMatch(autopilot, /priority: Number\(item\.radar\.score\)/);
});

test('aprovação automática só de quem cabe no freio, com marcador e preço oficial re-checado', () => {
  assert.match(autopilot, /planAutoApproval\(plan\.accepted\)/);
  assert.match(autopilot, /UPDATE offers o SET status='APPROVED'/);
  assert.match(autopilot, /AUTO_APPROVAL_MARKER/);
  assert.match(autopilot, /o\.status IN \('PENDING','NEEDS_REVIEW','READY','ARCHIVED'\)/);
  assert.match(autopilot, /ao\.status IN \('APPROVED','PUBLISHED'\)/);
  assert.equal(AUTO_APPROVAL_MARKER, 'AUTO_APPROVED_RANKING_V1');
  const accepted = [
    { offer_id: 'a', offer_status: 'PENDING', priority: 90 },
    { offer_id: 'a', offer_status: 'PENDING', priority: 90 },
    { offer_id: 'b', offer_status: 'APPROVED', priority: 80 },
    { offer_id: 'c', offer_status: 'REJECTED', priority: 99 },
    { offer_id: 'd', offer_status: 'NEEDS_REVIEW', priority: 70 },
  ];
  assert.deepEqual(planAutoApproval(accepted), [{ id: 'a', priority: 90 }, { id: 'd', priority: 70 }]);
});

test('quem não cabe no freio não é aprovado (fica PENDING) e sem preço oficial fresco não enfileira', () => {
  const candidates = Array.from({ length: 60 }, (_, i) => ({
    offer_id: 'o' + i, group_id: 'g1', priority: 100 - i, tier: 0,
    idempotency_key: 'k' + i, offer_status: 'PENDING', source: 'SHOPEE', category_id: 'c' + i,
    offerCreatedAt: '2026-12-26T10:00:00Z',
  }));
  const plan = planEnqueue(candidates, {}, 0, DEFAULT_QUEUE_LIMITS);
  assert.equal(plan.accepted.length, 56);
  assert.equal(plan.blockedByCapacity, 4);
  assert.equal(planAutoApproval(plan.accepted).length, 56);
  assert.match(autopilot, /item\.officialPriceFresh/);
  assert.match(autopilot, /blockedNoOfficialPrice/);
  assert.equal(isOfficialPriceFresh(new Date(Date.now() - 23 * 3600e3).toISOString()), true);
  assert.equal(isOfficialPriceFresh(new Date(Date.now() - 25 * 3600e3).toISOString()), false);
  assert.equal(isOfficialPriceFresh(null), false);
});

test('diversidade suave: fonte/categoria não monopolizam, sem deixar o freio vazio', () => {
  const ordered = Array.from({ length: 10 }, (_, i) => ({
    offer_id: 'o' + i, group_id: 'g1', source: i < 8 ? 'SHOPEE' : 'ALIEXPRESS', category_id: 'c' + i,
  }));
  const diversified = orderWithSoftDiversity(ordered, 10);
  assert.equal(diversified.length, 10);
  assert.ok(diversified.slice(0, 5).filter(x => x.source === 'SHOPEE').length <= 5);
  assert.ok(diversified.findIndex(x => x.source === 'ALIEXPRESS') < 8);
});

test('gates contrários à Regra Master removidos (desconto AliExpress, defaults 85/15)', () => {
  assert.doesNotMatch(aliReview, /discount < 10/);
  assert.doesNotMatch(aliReview, /AWAITING_HUMAN/);
  assert.match(aliReview, /AUTO_VALIDATED:/);
  assert.doesNotMatch(extensionJob, /AWAITING_HUMAN/);
  assert.match(extensionJob, /AUTO_VALIDATED:/);
  const radarAutopilot = read('api/radar/autopilot.js');
  assert.doesNotMatch(radarAutopilot, /\?\?85|\?\?15/);
  assert.doesNotMatch(autopilot, /validation_status='VALIDATED'\) AND/);
});

test('oferta nasce PENDING e humano continua como override (PUT api/data.js)', () => {
  assert.match(ingestion, /score,'PENDING',message\(v\)/);
  const data = read('api/data.js');
  assert.match(data, /entity==='offer'&&status==='APPROVED'/);
  assert.match(data, /allowed=\{offer:\['APPROVED'/);
  assert.doesNotMatch(data, /classificação exige revisão\. Escolha a categoria/);
});

// Fase E (canais): correções sem envio.
test('Fase E: chat not found/403 é permanente de destino, 429/transitório não', () => {
  assert.deepEqual(classifyTelegramDeliveryError({ status: 400, message: 'Bad Request: chat not found' }),
    { permanentDestination: true, reason: 'BLOCKED_ROUTING_CHAT_NOT_FOUND' });
  assert.equal(classifyTelegramDeliveryError({ status: 403, message: 'Forbidden: bot was blocked' }).permanentDestination, true);
  assert.equal(classifyTelegramDeliveryError({ status: 429, message: 'Too Many Requests' }).permanentDestination, false);
  assert.equal(classifyTelegramDeliveryError({ status: 500, message: 'Internal' }).permanentDestination, false);
  const job = read('api/jobs/telegram.js');
  assert.match(job, /classifyTelegramDeliveryError\(error\)/);
  assert.match(job, /markDestinationFailed/);
  assert.equal(TELEGRAM_MAX_ATTEMPTS, 5);
  assert.match(job, /MAX_ATTEMPTS_EXHAUSTED/);
});

test('Fase E: truncamento HTML não parte tag/entidade e fecha b/s', () => {
  const html = '<b>' + 'a'.repeat(2000) + '</b> &amp; fim';
  const out = truncateTelegramHtml(html, 1024);
  assert.ok(out.length <= 1024);
  assert.ok(out.endsWith('</b>'));
  const entity = truncateTelegramHtml('x'.repeat(1020) + '&amp;y', 1024);
  assert.ok(entity.length <= 1024);
  assert.doesNotMatch(entity, /&[a-z]*$/);
  assert.equal(truncateTelegramHtml('<b>ok</b>', 1024), '<b>ok</b>');
  const telegram = read('lib/telegram.js');
  assert.match(telegram, /truncateTelegramHtml\(telegramClean/);
  assert.doesNotMatch(telegram, /\.slice\(0,(1024|4096)\)/);
});
