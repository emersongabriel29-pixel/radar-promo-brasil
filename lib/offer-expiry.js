import { config } from 'hatchable';
import { db } from 'lib/radar-db.js';
import {
  ACTIVE_OFFER_STATUSES,
  DEFAULT_EXPIRY_BATCH,
  DISPATCH_RECHECK_CONFIG,
  EXPIRY_MARKER,
  OFFER_EXPIRY_HOURS,
  isOfferExpired48h,
  offerExpiryReference,
  parseDispatchRecheckConfig,
  planDispatchRecheck,
} from './offer-expiry-core.js';

// Expiração em lote da regra das 48 horas (núcleo puro e desenho completo
// em lib/offer-expiry-core.js). Sem re-export (`export {...} from`): o
// transform do runtime Hatchable (isolated-vm) rejeita essa sintaxe.
export {
  ACTIVE_OFFER_STATUSES,
  DEFAULT_EXPIRY_BATCH,
  DISPATCH_RECHECK_CONFIG,
  EXPIRY_MARKER,
  OFFER_EXPIRY_HOURS,
  isOfferExpired48h,
  offerExpiryReference,
  parseDispatchRecheckConfig,
  planDispatchRecheck,
};

// J6: modo da rechecagem no disparo (DISPATCHING entregar velha).
// Padrão 'off' = comportamento atual, sem mudar o modelo sem ordem de
// Emerson; 'observe' registra alerta e envia; 'block' não envia item
// velho e devolve a RETRY aguardando revalidação (expiração de 48h
// cancela depois se nunca revalidar). Ver lib/offer-expiry-core.js.
export async function loadDispatchRecheckConfig() {
  try {
    return parseDispatchRecheckConfig(await config.get(DISPATCH_RECHECK_CONFIG));
  } catch {
    return parseDispatchRecheckConfig(null);
  }
}

// Expira um lote limitado de ofertas ativas vencidas. Idempotente: oferta
// já ARCHIVED não é candidata de novo; reexecutar sem vencidas expira 0.
// Publicações ainda na fila (READY/RETRY/SCHEDULED) das ofertas expiradas
// são canceladas com marcador, para nada sair com preço vencido.
export async function expireStaleOffers({ limit = DEFAULT_EXPIRY_BATCH } = {}) {
  const batch = Math.max(1, Math.min(5000, Number(limit) || DEFAULT_EXPIRY_BATCH));
  const expired = await db.query(
    `WITH candidates AS (
       SELECT o.id, o.account_id, o.status AS prev_status,
              COALESCE(
                (SELECT max(ph.verified_at) FROM offer_price_history ph
                  WHERE ph.account_id = o.account_id AND ph.offer_id = o.id
                    AND ph.source_type = 'OFFICIAL_API' AND ph.verified_at IS NOT NULL),
                o.created_at) AS reference_at
       FROM offers o
       WHERE o.status IN ('PENDING','READY','APPROVED','PUBLISHED','SCHEDULED')
     ), stale AS (
       SELECT id, account_id, prev_status, reference_at FROM candidates
       WHERE reference_at <= now() - interval '48 hours'
       ORDER BY reference_at ASC
       LIMIT $1
     )
     UPDATE offers o SET
       status = 'ARCHIVED',
       classification_reason = concat_ws(' | ', NULLIF(o.classification_reason, ''),
         $2 || '@' || to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            || ' prev_status=' || s.prev_status
            || ' ref=' || to_char(s.reference_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')),
       updated_at = now()
     FROM stale s
     WHERE o.id = s.id AND o.account_id = s.account_id
       AND o.status IN ('PENDING','READY','APPROVED','PUBLISHED','SCHEDULED')
     RETURNING o.id, o.account_id, s.prev_status`,
    [batch, EXPIRY_MARKER],
  );
  const byPrevStatus = {};
  for (const row of expired.rows) byPrevStatus[row.prev_status] = (byPrevStatus[row.prev_status] || 0) + 1;

  let publicationsCancelled = 0;
  if (expired.rows.length) {
    const cancelled = await db.query(
      `UPDATE publications SET status = 'CANCELLED',
         error_message = $2
       WHERE offer_id = ANY($1::text[]) AND status IN ('READY','RETRY','SCHEDULED')
       RETURNING id`,
      [expired.rows.map((r) => r.id), EXPIRY_MARKER + ': oferta expirada após 48h sem preço oficial'],
    );
    publicationsCancelled = cancelled.rows.length;
  }

  const remaining = (await db.query(
    `SELECT count(*)::int AS n FROM offers o
     WHERE o.status IN ('PENDING','READY','APPROVED','PUBLISHED','SCHEDULED')
       AND COALESCE(
             (SELECT max(ph.verified_at) FROM offer_price_history ph
               WHERE ph.account_id = o.account_id AND ph.offer_id = o.id
                 AND ph.source_type = 'OFFICIAL_API' AND ph.verified_at IS NOT NULL),
             o.created_at) <= now() - interval '48 hours'`,
  )).rows[0].n;

  const result = {
    expired: expired.rows.length,
    byPrevStatus,
    publicationsCancelled,
    remainingStale: remaining,
    batchLimit: batch,
  };
  console.log('[offer-expiry-48h]', JSON.stringify(result));
  return result;
}
