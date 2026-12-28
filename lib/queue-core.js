// Fila de publicações — timeout, freio e alerta (ordem de Emerson em
// 2026-12-25: "Corrige a fila: timeout, freio e alerta").
//
// Causa raiz (relatório da regra das 48h): produtor ~1.350 publicações/dia
// potenciais contra entregador Telegram ~670/dia (14/turno); o scheduler
// morreu ~04–08/11 com timeout (SQLSTATE 57014) na consulta de candidatos
// sobre a fila crescente, sem watchdog, sem backpressure real
// (queueBackpressure era decorativo) e sem validade.
//
// Este núcleo é puro (sem Hatchable) para ser testável:
// - limites de profundidade derivados da capacidade observada do entregador
//   (14/turno, pico ~670/dia): padrão 56/destino (4 turnos) e 672 no total
//   (~1 dia de entrega). NÃO há limite arbitrário de 5/dia nem cooldown de
//   2h (proibidos por Emerson): o freio é profundidade da fila, não ritmo
//   de publicação. Preço oficial vale ≤24h no claim e oferta expira em 48h,
//   então fila maior que ~1 dia de capacidade só acumula item vencido.
// - planEnqueue: decide quem entra respeitando os limites, priorizando
//   oferta com preço oficial ≤24h, depois o ranking composto de publicação
//   (lib/publication-priority.js) e recência. Modelo automático de Emerson
//   (2026-12-26): quem cabe no freio é aprovado automaticamente; quem não
//   cabe fica PENDING e reranqueia no ciclo seguinte (expira em 48h). Quem não entra volta como bloqueado com
//   motivo, para log/resumo do job — nunca enfileira duplicado/vencido em
//   silêncio.
// - evaluateWatchdog: alerta quando há item elegível parado além do período
//   configurável sem entrega confirmada. Fila vazia/sem elegíveis = IDLE
//   saudável, sem alerta falso.
// - janela de claim: a consulta de candidatos lê só uma janela limitada
//   (ordenada por prioridade/idade via índice) em vez de ordenar a fila
//   inteira com joins pesados — era isso que estourava o timeout.

import { planCanonicalDedup } from './canonical-dedup.js';
import { salesOrderValue } from './publication-priority.js';

export const QUEUE_PER_DESTINATION_CONFIG = 'radar_queue_max_depth_per_destination';
export const QUEUE_TOTAL_CONFIG = 'radar_queue_max_depth_total';
export const QUEUE_WATCHDOG_STALL_CONFIG = 'radar_queue_watchdog_stall_minutes';

export const DEFAULT_QUEUE_LIMITS = Object.freeze({
  // 14 publicações/turno × 4 turnos por destino.
  perDestination: 56,
  // ~670/dia observados no pico do entregador ≈ 1 dia de capacidade.
  total: 672,
  // 2 turnos horários perdidos com item elegível parado = alerta.
  stallMinutes: 120,
});

export const QUEUE_ACTIVE_STATUSES = ['READY', 'RETRY', 'SCHEDULED', 'DISPATCHING'];

const clampInt = (value, fallback, min, max) => {
  const n = Math.floor(Number(String(value ?? '').trim().replace(',', '.')));
  if (!Number.isFinite(n) || n < min) return fallback;
  return Math.min(max, n);
};

export function parseQueueLimits(raw = {}) {
  const perDestination = clampInt(raw.perDestination, DEFAULT_QUEUE_LIMITS.perDestination, 1, 10000);
  const total = clampInt(raw.total, DEFAULT_QUEUE_LIMITS.total, 1, 100000);
  const stallMinutes = clampInt(raw.stallMinutes, DEFAULT_QUEUE_LIMITS.stallMinutes, 5, 10080);
  return { perDestination, total: Math.max(total, perDestination), stallMinutes };
}

// Tier de prioridade do freio (modelo automático, 2026-12-26): 0 = preço
// oficial OFFICIAL_API ≤24h (elegível à aprovação automática por ranking),
// 1 = sem preço oficial fresco (fica PENDING reranqueando até revalidar ou
// expirar em 48h). Não existe tier "aguardando humano".
export function candidateTier({ officialVerifiedAt } = {}, now = new Date()) {
  const verified = officialVerifiedAt ? new Date(officialVerifiedAt).getTime() : NaN;
  if (Number.isFinite(verified) && now.getTime() - verified <= 24 * 60 * 60 * 1000 && verified <= now.getTime()) return 0;
  return 1;
}

// Diversidade suave por destino: na primeira passagem, nenhuma fonte nem
// categoria ocupa mais da metade da janela de seleção do destino; a
// segunda passagem preenche o restante na ordem do ranking (nunca bloqueia
// nem deixa o freio vazio havendo candidato). É regra de qualidade do
// canal, não gate comercial.
//
// Correção 2026-12-27 (frente ranking/dedup): antes o teto era metade da
// profundidade da fila (56/2 = 28/fonte/categoria), que nunca mordia na
// escala do piloto (2/destino/dia, 16/dia no total) — a cabeça da fila
// podia ser 16 da mesma fonte. Agora o teto é proporcional à janela que
// realmente publica (options.selectionWindowPerDestination; no piloto,
// maxPerDestinationDay=2 => teto 1/fonte/categoria na 1ª passagem) e os
// contadores nascem semeados com a composição já enfileirada
// (options.existingByGroupSource/existingByGroupCategory), em vez de
// ignorar a fila existente. A 2ª passagem continua preenchendo tudo.
export function diversityCap(perDestination = DEFAULT_QUEUE_LIMITS.perDestination, options = {}) {
  const depth = Math.max(1, Math.floor(Number(perDestination) || DEFAULT_QUEUE_LIMITS.perDestination));
  const windowRaw = Math.floor(Number(options.selectionWindowPerDestination));
  const window = Number.isFinite(windowRaw) && windowRaw > 0 ? Math.min(depth, windowRaw) : depth;
  return Math.max(1, Math.ceil(window / 2));
}

export function orderWithSoftDiversity(ordered = [], perDestination = DEFAULT_QUEUE_LIMITS.perDestination, options = {}) {
  const cap = diversityCap(perDestination, options);
  const seed = counts => new Map(Object.entries(counts || {})
    .map(([k, v]) => [k, Math.max(0, Math.floor(Number(v) || 0))]));
  const sourceCounts = seed(options.existingByGroupSource);
  const categoryCounts = seed(options.existingByGroupCategory);
  const first = [];
  const deferred = [];
  for (const candidate of ordered) {
    const sourceKey = candidate.group_id + '|' + String(candidate.source || 'UNKNOWN').toUpperCase();
    const categoryKey = candidate.group_id + '|' + String(candidate.category_id || candidate.offer_id || 'UNKNOWN');
    if ((sourceCounts.get(sourceKey) || 0) >= cap || (categoryCounts.get(categoryKey) || 0) >= cap) {
      deferred.push(candidate);
      continue;
    }
    sourceCounts.set(sourceKey, (sourceCounts.get(sourceKey) || 0) + 1);
    categoryCounts.set(categoryKey, (categoryCounts.get(categoryKey) || 0) + 1);
    first.push(candidate);
  }
  return [...first, ...deferred];
}

// Comissão normalizada para o desempate final (fração ou percentual);
// ausente/inválida = -1 (perde para qualquer comissão conhecida, inclusive 0).
const commissionOf = (candidate) => {
  const raw = candidate?.commission_rate ?? candidate?.commissionRate;
  if (raw === null || raw === undefined || raw === '') return -1;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return -1;
  return n <= 1 ? n * 100 : n;
};

const timeOf = (value) => {
  const t = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(t) ? t : 0;
};

// Ordem determinística (idempotente): tier, prioridade desc, oferta mais
// ANTIGA primeiro, desempate estável por chave. Correção 2026-12-27:
// antes o planEnqueue desempatava pela mais recente, contra o seletor
// (lib/autopilot.js: o.created_at ASC, anti-starvation J2) e contra o
// claim (selectClaimCandidates: mais antiga primeiro) — a mesma oferta
// mudava de posição entre seleção e fila. Agora os três concordam:
// idade maior vence o empate (quem espera há mais tempo publica antes;
// o aging do PENDING já cuida do resto). Comissão é só o ÚLTIMO desempate,
// depois de score e idade (decisão de Emerson, 2026-12-27 18:54): oferta
// pior com comissão maior nunca passa na frente; ela só decide entre
// ofertas empatadas em score e idade. Fora do score composto
// (lib/publication-priority.js, peso 0).
export function compareQueueCandidates(a, b) {
  const tier = (a.tier ?? 1) - (b.tier ?? 1);
  if (tier) return tier;
  // Mais vendidas primeiro (Emerson, 2026-12-27 22:54), sem limiar fixo:
  // vendas conhecidas pelo número real, desconhecidas pelo neutro 99
  // (lib/publication-priority.js) — nunca rejeita, só ordena a chamada.
  const sales = salesOrderValue(b) - salesOrderValue(a);
  if (sales) return sales;
  const priority = (Number(b.priority) || 0) - (Number(a.priority) || 0);
  if (priority) return priority;
  const age = timeOf(a.offerCreatedAt ?? a.createdAt) - timeOf(b.offerCreatedAt ?? b.createdAt);
  if (age) return age;
  const commission = commissionOf(b) - commissionOf(a);
  if (commission) return commission;
  return String(a.idempotency_key || a.id || '').localeCompare(String(b.idempotency_key || b.id || ''));
}

// Freio: aceita candidatos (já deduplicados por oferta+destino) até a
// profundidade configurada por destino e no total. Não altera a entrada.
//
// Dedup canônico entre fontes (2026-12-27, lib/canonical-dedup.js): a
// mesma promoção vinda de duas fontes (ex.: Lomadee + Shopee) publica só
// pela variante representante (comissão válida da fonte oficial); os
// candidatos das demais variantes são segurados NESTE ciclo com motivo
// DUPLICATE_CANONICAL_HELD — a oferta não é rejeitada nem apagada, fica
// PENDING e reranqueia no ciclo seguinte. O representante pode ir a
// vários destinos (roteamento existente); duplicata da mesma promoção em
// destinos diferentes no mesmo ciclo, nunca. Candidato sem título não
// entra no dedup (sinal insuficiente, nunca suprime por chute).
// options: { selectionWindowPerDestination, existingByGroupSource,
// existingByGroupCategory } para a diversidade proporcional ao piloto.
export function planEnqueue(candidates = [], depthsByGroup = {}, totalDepth = 0, limits = DEFAULT_QUEUE_LIMITS, options = {}) {
  const parsed = parseQueueLimits(limits);
  const seen = new Set();
  const unique = [];
  let duplicates = 0;
  for (const candidate of candidates) {
    const key = candidate.idempotency_key || `${candidate.offer_id}|${candidate.group_id}`;
    if (seen.has(key)) { duplicates++; continue; }
    seen.add(key);
    unique.push(candidate);
  }
  const offersById = new Map();
  for (const candidate of unique) {
    if (!offersById.has(candidate.offer_id)) offersById.set(candidate.offer_id, candidate);
  }
  const dedup = planCanonicalDedup([...offersById.values()].map(candidate => ({
    ...candidate,
    id: candidate.offer_id,
    created_at: candidate.offerCreatedAt ?? candidate.offer_created_at ?? candidate.createdAt,
  })));
  const heldCanonical = [];
  const eligible = [];
  for (const candidate of unique) {
    if (dedup.heldOfferIds.has(candidate.offer_id)) {
      heldCanonical.push({ ...candidate, blockedReason: 'DUPLICATE_CANONICAL_HELD' });
    } else {
      eligible.push(candidate);
    }
  }
  const ordered = orderWithSoftDiversity(
    [...eligible].sort(compareQueueCandidates), parsed.perDestination, options);
  const groupDepth = new Map(Object.entries(depthsByGroup).map(([k, v]) => [k, Math.max(0, Math.floor(Number(v) || 0))]));
  let total = Math.max(0, Math.floor(Number(totalDepth) || 0));
  const accepted = [];
  const blocked = [];
  const byReason = {};
  for (const candidate of ordered) {
    const depth = groupDepth.get(candidate.group_id) || 0;
    let reason = null;
    if (depth >= parsed.perDestination) reason = 'QUEUE_FULL_DESTINATION';
    else if (total >= parsed.total) reason = 'QUEUE_FULL_TOTAL';
    if (reason) {
      blocked.push({ ...candidate, blockedReason: reason, destinationDepth: depth, totalDepth: total });
      byReason[reason] = (byReason[reason] || 0) + 1;
      continue;
    }
    accepted.push(candidate);
    groupDepth.set(candidate.group_id, depth + 1);
    total++;
  }
  if (heldCanonical.length) {
    byReason.DUPLICATE_CANONICAL_HELD = heldCanonical.length;
  }
  return {
    accepted,
    blocked,
    blockedByCapacity: blocked.length,
    blockedDuplicates: duplicates,
    // Duplicatas canônicas seguradas neste ciclo (oferta preservada,
    // PENDING, reranqueia) + grupos com variantes/fontes/links/SubIDs.
    heldCanonical,
    blockedCanonicalDuplicates: heldCanonical.length,
    canonicalDuplicateGroups: dedup.duplicateGroups,
    byReason,
    limits: parsed,
    depthsAfter: Object.fromEntries(groupDepth),
    totalDepthAfter: total,
  };
}

// Janela limitada da consulta de candidatos/claim: nunca ordenar a fila
// inteira. 8× o lote, teto 1.000 linhas examinadas por turno.
export function claimWindowSize(limit) {
  const batch = Math.max(1, Math.min(100, Math.floor(Number(limit) || 14)));
  return Math.min(1000, Math.max(200, batch * 8));
}

// Simulação pura da seleção de claim (mesma semântica do SQL em
// api/jobs/telegram.js): janela por prioridade/idade, reranqueio por score
// dentro da janela, corte no lote. Determinística e idempotente.
export function selectClaimCandidates(rows = [], limit = 14) {
  const batch = Math.max(1, Math.floor(Number(limit) || 14));
  const seen = new Set();
  const unique = rows.filter((row) => {
    if (!row || seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
  const windowRows = [...unique]
    .sort((a, b) => salesOrderValue(b) - salesOrderValue(a)
      || (Number(b.priority) || 0) - (Number(a.priority) || 0)
      || timeOf(a.createdAt) - timeOf(b.createdAt)
      || commissionOf(b) - commissionOf(a)
      || String(a.id).localeCompare(String(b.id)))
    .slice(0, claimWindowSize(batch));
  return windowRows
    .sort((a, b) => salesOrderValue(b) - salesOrderValue(a)
      || (Number(b.score ?? b.priority) || 0) - (Number(a.score ?? a.priority) || 0)
      || timeOf(a.createdAt) - timeOf(b.createdAt)
      || commissionOf(b) - commissionOf(a)
      || String(a.id).localeCompare(String(b.id)))
    .slice(0, batch);
}

// Watchdog: alerta só com item elegível parado além do período configurável
// e sem entrega confirmada nesse período. Sem elegíveis = saudável (IDLE),
// mesmo que a última entrega seja antiga (estado atual: fila vazia).
export function evaluateWatchdog({
  eligibleDepth = 0,
  oldestEligibleAt = null,
  lastConfirmedDeliveryAt = null,
  schedulerEnabled = null,
  now = new Date(),
  stallMinutes = DEFAULT_QUEUE_LIMITS.stallMinutes,
} = {}) {
  const stall = clampInt(stallMinutes, DEFAULT_QUEUE_LIMITS.stallMinutes, 5, 10080);
  const depth = Math.max(0, Math.floor(Number(eligibleDepth) || 0));
  const oldestAgeMinutes = oldestEligibleAt
    ? Math.max(0, Math.round((now.getTime() - timeOf(oldestEligibleAt)) / 60000))
    : null;
  const sinceDeliveryMinutes = lastConfirmedDeliveryAt
    ? Math.max(0, Math.round((now.getTime() - timeOf(lastConfirmedDeliveryAt)) / 60000))
    : null;
  if (!depth) {
    return { state: 'IDLE', alert: false, reasons: [], eligibleDepth: 0, oldestAgeMinutes, sinceDeliveryMinutes, stallMinutes: stall };
  }
  const reasons = [];
  const oldestStalled = oldestAgeMinutes !== null && oldestAgeMinutes > stall;
  const deliveryStalled = sinceDeliveryMinutes === null || sinceDeliveryMinutes > stall;
  if (oldestStalled && deliveryStalled) reasons.push('ELIGIBLE_QUEUE_STALLED');
  if (oldestStalled && schedulerEnabled === false) reasons.push('SCHEDULER_DISABLED_WITH_ELIGIBLE_QUEUE');
  if (oldestStalled && sinceDeliveryMinutes === null) reasons.push('NO_CONFIRMED_DELIVERY');
  const alert = reasons.length > 0;
  return {
    state: alert ? 'ALERT' : 'HEALTHY',
    alert,
    reasons,
    eligibleDepth: depth,
    oldestAgeMinutes,
    sinceDeliveryMinutes,
    stallMinutes: stall,
  };
}
