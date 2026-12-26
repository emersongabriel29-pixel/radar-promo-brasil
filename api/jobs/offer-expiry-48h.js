import { expireStaleOffers } from 'lib/offer-expiry.js';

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
  return res.json({ ok: true, rule: '48h-sem-preco-oficial', ...result });
}
