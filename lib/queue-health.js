// Saúde da fila de publicações: profundidade, freio e watchdog.
//
// Ordem de Emerson em 2026-12-25: "Corrige a fila: timeout, freio e alerta".
// - Freio (backpressure real): nenhum enfileirador (autopilot, lote manual,
//   publicação manual, recorrência) insere além da profundidade configurada
//   por destino/total, derivada da capacidade do entregador (~14/turno,
//   pico ~670/dia). Sem limite de 5/dia e sem cooldown de 2h.
// - Alerta (watchdog): item elegível parado além do período configurável
//   sem entrega confirmada gera alerta visível no readiness e log do job
//   horário — sem enviar mensagem externa. Fila vazia = IDLE saudável.
// Todas as consultas são limitadas (janela/índice), sem varredura da fila
// inteira: era a consulta sem limite que morreu com timeout (57014).
import { config } from 'hatchable';
import { eligiblePublication } from './delivery.js';
import {
  QUEUE_ACTIVE_STATUSES,
  QUEUE_PER_DESTINATION_CONFIG,
  QUEUE_TOTAL_CONFIG,
  QUEUE_WATCHDOG_STALL_CONFIG,
  evaluateWatchdog,
  parseQueueLimits,
} from './queue-core.js';

export async function loadQueueLimits() {
  const read = async (key) => {
    try { return await config.get(key); } catch { return null; }
  };
  const [perDestination, total, stallMinutes] = await Promise.all([
    read(QUEUE_PER_DESTINATION_CONFIG),
    read(QUEUE_TOTAL_CONFIG),
    read(QUEUE_WATCHDOG_STALL_CONFIG),
  ]);
  return parseQueueLimits({ perDestination, total, stallMinutes });
}

const ACTIVE_SQL = QUEUE_ACTIVE_STATUSES.map((s) => `'${s}'`).join(',');

// Profundidade atual por destino (READY/RETRY/SCHEDULED/DISPATCHING).
export async function queueDepths(db, accountId) {
  const rows = (await db.query(
    `SELECT p.group_id AS "groupId", g.platform, g.name AS "groupName", count(*)::int AS depth
     FROM publications p
     JOIN promo_groups g ON g.id = p.group_id AND g.account_id = p.account_id
     WHERE p.account_id = $1 AND p.status IN (${ACTIVE_SQL})
     GROUP BY p.group_id, g.platform, g.name
     ORDER BY depth DESC, p.group_id
     LIMIT 100`,
    [accountId],
  )).rows;
  const byGroup = {};
  let total = 0;
  for (const row of rows) { byGroup[row.groupId] = row.depth; total += row.depth; }
  return { byGroup, total, destinations: rows };
}

// Composição da fila ativa por destino+fonte e destino+categoria
// (2026-12-27): semeia a diversidade do planEnqueue para ela enxergar o
// que já está enfileirado, em vez de contar só os candidatos do ciclo.
// Chaves no formato de lib/queue-core.js: "group_id|FONTE" e
// "group_id|category_id". Consulta limitada aos status ativos.
export async function queueComposition(db, accountId) {
  const rows = (await db.query(
    `SELECT p.group_id AS "groupId", upper(COALESCE(o.source,'UNKNOWN')) AS source,
            COALESCE(o.category_id, o.id) AS "categoryId", count(*)::int AS n
     FROM publications p
     JOIN offers o ON o.id = p.offer_id AND o.account_id = p.account_id
     WHERE p.account_id = $1 AND p.status IN (${ACTIVE_SQL})
     GROUP BY p.group_id, upper(COALESCE(o.source,'UNKNOWN')), COALESCE(o.category_id, o.id)
     LIMIT 2000`,
    [accountId],
  )).rows;
  const byGroupSource = {};
  const byGroupCategory = {};
  for (const row of rows) {
    const sourceKey = row.groupId + '|' + row.source;
    const categoryKey = row.groupId + '|' + row.categoryId;
    byGroupSource[sourceKey] = (byGroupSource[sourceKey] || 0) + row.n;
    byGroupCategory[categoryKey] = (byGroupCategory[categoryKey] || 0) + row.n;
  }
  return { byGroupSource, byGroupCategory };
}

// Capacidade para enfileirar mais `count` itens num destino.
export async function checkEnqueueCapacity(db, accountId, groupId, count = 1, limits = null) {
  const parsed = limits ? parseQueueLimits(limits) : await loadQueueLimits();
  const wanted = Math.max(1, Math.floor(Number(count) || 1));
  const { byGroup, total } = await queueDepths(db, accountId);
  const depth = byGroup[groupId] || 0;
  const headroom = Math.max(0, Math.min(parsed.perDestination - depth, parsed.total - total));
  const allowed = headroom >= wanted;
  return {
    allowed,
    headroom,
    destinationDepth: depth,
    totalDepth: total,
    limits: parsed,
    reason: allowed ? null : (depth >= parsed.perDestination ? 'QUEUE_FULL_DESTINATION' : 'QUEUE_FULL_TOTAL'),
  };
}

// Estado do entregador + fila elegível + última entrega confirmada.
// Elegíveis são contados numa janela limitada dos itens mais antigos
// (índice parcial idx_publications_queue_oldest), com as mesmas travas da
// Gate do claim (oferta aprovada — automática por ranking ou override — + preço oficial ≤24h).
export async function getQueueHealth(db, accountId, limits = null) {
  const parsed = limits ? parseQueueLimits(limits) : await loadQueueLimits();
  const [depths, eligible, lastDelivery, scheduler] = await Promise.all([
    queueDepths(db, accountId),
    db.query(
      `WITH window_rows AS (
         SELECT p.id, p.account_id, p.offer_id, p.group_id, p.content_type,
                p.schedule_id, p.eligibility_policy_version, p.created_at
         FROM publications p
         WHERE p.account_id = $1 AND p.status IN ('READY','RETRY')
           AND (p.next_attempt_at IS NULL OR p.next_attempt_at <= now())
         ORDER BY p.created_at ASC
         LIMIT 501
       )
       SELECT count(*)::int AS eligible_depth, min(p.created_at) AS oldest_eligible_at
       FROM window_rows p
       JOIN promo_groups g ON g.id = p.group_id AND g.account_id = p.account_id
       WHERE g.status = 'ACTIVE' AND NULLIF(trim(g.external_id), '') IS NOT NULL
         AND ${eligiblePublication}`,
      [accountId],
    ),
    db.query(
      `SELECT max(published_at) AS last_confirmed_delivery_at
       FROM publications
       WHERE account_id = $1 AND status = 'PUBLISHED'
         AND published_at IS NOT NULL AND NULLIF(external_message_id, '') IS NOT NULL`,
      [accountId],
    ),
    db.query(
      `SELECT enabled, interval_minutes, batch_size, last_run_at, next_turn_at, last_result
       FROM publication_scheduler_settings WHERE account_id = $1`,
      [accountId],
    ),
  ]);
  const eligibleDepth = Number(eligible.rows[0]?.eligible_depth || 0);
  const oldestEligibleAt = eligible.rows[0]?.oldest_eligible_at || null;
  const lastConfirmedDeliveryAt = lastDelivery.rows[0]?.last_confirmed_delivery_at || null;
  const settings = scheduler.rows[0] || null;
  const watchdog = evaluateWatchdog({
    eligibleDepth,
    oldestEligibleAt,
    lastConfirmedDeliveryAt,
    schedulerEnabled: settings ? settings.enabled === true : null,
    stallMinutes: parsed.stallMinutes,
  });
  return {
    state: watchdog.state,
    alert: watchdog.alert,
    reasons: watchdog.reasons,
    eligibleDepth,
    eligibleScanTruncated: eligibleDepth > 500,
    oldestEligibleAt,
    oldestEligibleAgeMinutes: watchdog.oldestAgeMinutes,
    lastConfirmedDeliveryAt,
    minutesSinceLastConfirmedDelivery: watchdog.sinceDeliveryMinutes,
    totalDepth: depths.total,
    depthsByDestination: depths.destinations,
    limits: parsed,
    deliverer: settings ? {
      schedulerConfigured: true,
      enabled: settings.enabled === true,
      intervalMinutes: settings.interval_minutes,
      batchSize: settings.batch_size,
      lastRunAt: settings.last_run_at,
      nextTurnAt: settings.next_turn_at,
      lastResult: settings.last_result || null,
    } : { schedulerConfigured: false, enabled: false },
    checkedAt: new Date().toISOString(),
  };
}

// Watchdog horário (chamado pelo job de expiração 48h, que já roda de hora
// em hora, e pelo scheduler Telegram): registra alerta em log, sem enviar
// mensagem externa. Contas limitadas e consultas limitadas.
export async function runQueueWatchdog(db, accountIds = null) {
  const limits = await loadQueueLimits();
  let ids = Array.isArray(accountIds) ? accountIds.filter(Boolean).slice(0, 25) : null;
  if (!ids) {
    ids = (await db.query(
      `SELECT account_id FROM publications
       WHERE status IN ('READY','RETRY')
       GROUP BY account_id
       ORDER BY min(created_at) ASC
       LIMIT 25`,
    )).rows.map((row) => row.account_id);
  }
  const results = [];
  for (const accountId of ids) {
    try {
      const health = await getQueueHealth(db, accountId, limits);
      const summary = {
        accountId,
        state: health.state,
        alert: health.alert,
        reasons: health.reasons,
        eligibleDepth: health.eligibleDepth,
        oldestEligibleAgeMinutes: health.oldestEligibleAgeMinutes,
        lastConfirmedDeliveryAt: health.lastConfirmedDeliveryAt,
        totalDepth: health.totalDepth,
      };
      if (health.alert) console.warn('[queue-watchdog] ALERT', JSON.stringify(summary));
      else console.log('[queue-watchdog]', JSON.stringify(summary));
      results.push(summary);
    } catch (error) {
      console.error('[queue-watchdog] check failed', accountId, String(error?.code || error?.name || 'ERROR').slice(0, 60));
      results.push({ accountId, state: 'UNKNOWN', alert: false, reasons: ['WATCHDOG_CHECK_FAILED'] });
    }
  }
  return { checked: results.length, alerts: results.filter((r) => r.alert).length, results };
}
