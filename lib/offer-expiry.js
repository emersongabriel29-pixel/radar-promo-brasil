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

// Rechecagem no disparo (DISPATCHING entregar velha): block fixo por
// decisão de Emerson. Item com caminho volta a RETRY; sem caminho
// (expirado/arquivado/rejeitado/sem oferta/preço divergente) cancela
// terminal, sem zumbi em RETRY. Ver lib/offer-expiry-core.js.
export async function loadDispatchRecheckConfig() {
  try {
    return parseDispatchRecheckConfig(await config.get(DISPATCH_RECHECK_CONFIG));
  } catch {
    return parseDispatchRecheckConfig(null);
  }
}

// Estado da oferta para a rechecagem: última revalidação oficial que
// BATE com o preço atual e última oficial qualquer (divergência).
export async function fetchDispatchRecheckState(offerId, accountId) {
  if (!offerId) return { offerExists: false };
  const row = (await db.query(`
    SELECT o.status AS "offerStatus", o.created_at AS "offerCreatedAt",
      (SELECT max(ph.verified_at) FROM offer_price_history ph
        WHERE ph.account_id=o.account_id AND ph.offer_id=o.id
          AND ph.source_type IN ('OFFICIAL_API','MANUAL_AFFILIATE_PAGE') AND ph.verified_at IS NOT NULL
          AND ph.price=o.current_price
          AND ph.original_price IS NOT DISTINCT FROM o.original_price) AS "lastOfficialVerifiedAt",
      latest.verified_at AS "latestOfficialVerifiedAt", latest.source_type AS "priceSourceType",
      (latest.verified_at IS NOT NULL AND latest.price=o.current_price
        AND latest.original_price IS NOT DISTINCT FROM o.original_price) AS "latestOfficialPriceMatches"
    FROM offers o
    LEFT JOIN LATERAL (
      SELECT verified_at, price, original_price, source_type FROM offer_price_history
      WHERE account_id=o.account_id AND offer_id=o.id
        AND source_type IN ('OFFICIAL_API','MANUAL_AFFILIATE_PAGE') AND verified_at IS NOT NULL
      ORDER BY verified_at DESC LIMIT 1
    ) latest ON true
    WHERE o.id=$1 AND o.account_id=$2`, [offerId, accountId])).rows[0];
  return row ? { offerExists: true, ...row } : { offerExists: false };
}

// Aplica o plano da rechecagem a um item DISPATCHING já claimado.
// Retorna o plano; 'send' não escreve nada.
export async function settleDispatchRecheck({ publicationId, accountId, dispatchToken, item }) {
  const state = item?.offerId || item?.offer_id
    ? await fetchDispatchRecheckState(item.offerId || item.offer_id, accountId)
    : {};
  const plan = planDispatchRecheck({ ...item, ...state }, await loadDispatchRecheckConfig());
  if (plan.action === 'defer') {
    await db.query("UPDATE publications SET status='RETRY',attempts=GREATEST(attempts-1,0),next_attempt_at=now()+interval '1 hour',dispatch_token=NULL,connection_id=NULL,error_message=$3 WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$4",
      [publicationId, accountId, 'DISPATCH_RECHECK_STALE: ' + plan.reason, dispatchToken]);
  } else if (plan.action === 'cancel') {
    await db.query("UPDATE publications SET status='CANCELLED',attempts=GREATEST(attempts-1,0),next_attempt_at=NULL,dispatch_token=NULL,connection_id=NULL,error_message=$3 WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$4",
      [publicationId, accountId, 'DISPATCH_RECHECK_CANCELLED: ' + plan.reason, dispatchToken]);
  }
  return plan;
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
                    AND ph.source_type IN ('OFFICIAL_API','MANUAL_AFFILIATE_PAGE') AND ph.verified_at IS NOT NULL),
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
                 AND ph.source_type IN ('OFFICIAL_API','MANUAL_AFFILIATE_PAGE') AND ph.verified_at IS NOT NULL),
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
