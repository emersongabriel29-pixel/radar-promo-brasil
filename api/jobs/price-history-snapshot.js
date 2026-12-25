import { runDailyPriceSnapshot } from 'lib/price-history.js';

// Snapshot diário do histórico de preços próprio do Radar.
// Agendado em hatchable.toml ([[cron]] 17 9 * * * UTC = 06:17 America/Sao_Paulo).
// Só lê preços já presentes em `offers`; não chama API externa, não publica
// nada e não marca verificação oficial. Idempotente por dia.
export const access = 'scheduler';
export const methods = ['POST'];

export default async function handler(req, res) {
  const result = await runDailyPriceSnapshot();
  return res.json({ ok: true, ...result });
}
