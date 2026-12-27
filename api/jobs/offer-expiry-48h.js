import { db } from 'lib/radar-db.js';
import { expireStaleOffers } from 'lib/offer-expiry.js';
import { runQueueWatchdog } from 'lib/queue-health.js';
import { runDiscoveryRetention } from 'lib/discovery-retention.js';

// Regra das 48 horas (Emerson, 2026-12-25): oferta ativa sem revalidação
// de preço oficial (OFFICIAL_API) há mais de 48h sai do catálogo/fila por
// expiração registrada e reversível (ARCHIVED + marcador, sem DELETE).
// Agendado em hatchable.toml ([[cron]] 23 * * * * UTC, de hora em hora —
// mínimo do plano Free). Só expira: não coleta, não publica, não envia
// mensagem, não gasta. Idempotente e com lote limitado por execução;
// o restante vencido sai nas horas seguintes (remainingStale no retorno).
export const access = 'scheduler';
export const methods = ['POST'];

export default async function handler(req, res) {
  const result = await expireStaleOffers();
  // Watchdog da fila no mesmo cron horário (sem cron novo, sem religar
  // coleta/entrega, sem mensagem externa): elegível parado além do período
  // configurável sem entrega confirmada vira ALERT em log e no readiness.
  let queueWatchdog = null;
  try { queueWatchdog = await runQueueWatchdog(db); }
  catch (error) { console.error('[queue-watchdog] hourly check failed', String(error?.code || error?.name || 'ERROR').slice(0, 60)); }
  // Retenção de descoberta 48h (Emerson, 2026-12-26) no mesmo cron
  // horário: snapshots e itens sem oferta vinculada vencidos saem em
  // lote limitado; histórico de preços/ofertas/publicações intactos.
  let discoveryRetention = null;
  try { discoveryRetention = await runDiscoveryRetention(); }
  catch (error) { console.error('[discovery-retention] hourly check failed', String(error?.code || error?.name || 'ERROR').slice(0, 60)); }
  return res.json({ ok: true, rule: '48h-sem-preco-oficial', ...result, queueWatchdog, discoveryRetention });
}
