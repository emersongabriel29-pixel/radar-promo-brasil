import { db } from 'lib/radar-db.js';

// Retenção de descoberta 48h (regra permanente de Emerson, 2026-12-26):
// snapshots de descoberta e itens de descoberta SEM oferta vinculada com
// mais de 48 horas saem automaticamente. Itens vinculados a oferta ficam
// (trilha de origem). Histórico de preços (offer_price_history) é tabela
// separada e nunca entra neste expurgo; ofertas e publicações intactas.
// Webhooks guardam 60 dias. Lote limitado por execução, idempotente; o
// restante vencido sai nas horas seguintes (remaining no retorno).
export const DISCOVERY_RETENTION_HOURS = 48;
export const WEBHOOK_RETENTION_DAYS = 60;
export const RETENTION_BATCH = 20000;

async function deleteBatch(connection, sql, params) {
  const result = await connection.query(sql, params);
  return result.rowCount ?? result.rows?.length ?? 0;
}

export async function runDiscoveryRetention({ connection = db, batch = RETENTION_BATCH } = {}) {
  const limit = Math.max(1, Math.min(50000, Number(batch) || RETENTION_BATCH));
  const snapshots = await deleteBatch(connection,
    `DELETE FROM affiliate_discovery_snapshots WHERE id IN (
       SELECT id FROM affiliate_discovery_snapshots
       WHERE captured_at < now() - interval '${DISCOVERY_RETENTION_HOURS} hours'
       ORDER BY captured_at LIMIT $1)`, [limit]);
  const items = await deleteBatch(connection,
    `DELETE FROM affiliate_discovery_items WHERE id IN (
       SELECT id FROM affiliate_discovery_items
       WHERE offer_id IS NULL
         AND last_seen_at < now() - interval '${DISCOVERY_RETENTION_HOURS} hours'
       ORDER BY last_seen_at LIMIT $1)`, [limit]);
  const webhooks = await deleteBatch(connection,
    `DELETE FROM webhook_events WHERE id IN (
       SELECT id FROM webhook_events
       WHERE created_at < now() - interval '${WEBHOOK_RETENTION_DAYS} days'
       ORDER BY created_at LIMIT $1)`, [limit]);
  const remainingRows = (await connection.query(
    `SELECT
       (SELECT count(*)::bigint FROM affiliate_discovery_snapshots WHERE captured_at < now() - interval '${DISCOVERY_RETENTION_HOURS} hours') AS snapshots,
       (SELECT count(*)::bigint FROM affiliate_discovery_items WHERE offer_id IS NULL AND last_seen_at < now() - interval '${DISCOVERY_RETENTION_HOURS} hours') AS items,
       (SELECT count(*)::bigint FROM webhook_events WHERE created_at < now() - interval '${WEBHOOK_RETENTION_DAYS} days') AS webhooks`
  )).rows[0];
  return {
    rule: 'descoberta-48h',
    deleted: { snapshots, items, webhooks, total: snapshots + items + webhooks },
    remaining: {
      snapshots: Number(remainingRows.snapshots),
      items: Number(remainingRows.items),
      webhooks: Number(remainingRows.webhooks)
    }
  };
}
