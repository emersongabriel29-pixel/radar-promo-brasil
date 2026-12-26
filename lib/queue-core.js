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
// categoria ocupa mais da metade da profundidade do destino; a segunda
// passagem preenche o restante na ordem do ranking (nunca bloqueia nem
// deixa o freio vazio havendo candidato). É regra de qualidade do canal,
// não gate comercial.
export function orderWithSoftDiversity(ordered = [], perDestination = DEFAULT_QUEUE_LIMITS.perDestination) {
  const cap = Math.max(1, Math.ceil((Number(perDestination) || DEFAULT_QUEUE_LIMITS.perDestination) / 2));
  const sourceCounts = new Map();
  const categoryCounts = new Map();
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

const timeOf = (value) => {
  const t = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(t) ? t : 0;
};

// Ordem determinística (idempotente): tier, prioridade desc, oferta mais
// recente primeiro, desempate estável por chave.
export function compareQueueCandidates(a, b) {
  const tier = (a.tier ?? 1) - (b.tier ?? 1);
  if (tier) return tier;
  const priority = (Number(b.priority) || 0) - (Number(a.priority) || 0);
  if (priority) return priority;
  const recency = timeOf(b.offerCreatedAt ?? b.createdAt) - timeOf(a.offerCreatedAt ?? a.createdAt);
  if (recency) return recency;
  return String(a.idempotency_key || a.id || '').localeCompare(String(b.idempotency_key || b.id || ''));
}

// Freio: aceita candidatos (já deduplicados por oferta+destino) até a
// profundidade configurada por destino e no total. Não altera a entrada.
export function planEnqueue(candidates = [], depthsByGroup = {}, totalDepth = 0, limits = DEFAULT_QUEUE_LIMITS) {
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
  const ordered = orderWithSoftDiversity([...unique].sort(compareQueueCandidates), parsed.perDestination);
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
  return {
    accepted,
    blocked,
    blockedByCapacity: blocked.length,
    blockedDuplicates: duplicates,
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
    .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0)
      || timeOf(a.createdAt) - timeOf(b.createdAt)
      || String(a.id).localeCompare(String(b.id)))
    .slice(0, claimWindowSize(batch));
  return windowRows
    .sort((a, b) => (Number(b.score ?? b.priority) || 0) - (Number(a.score ?? a.priority) || 0)
      || timeOf(a.createdAt) - timeOf(b.createdAt)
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
