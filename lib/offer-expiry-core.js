// Regra das 48 horas (ordem de Emerson em 2026-12-25): oferta ativa sem
// revalidação de preço oficial (OFFICIAL_API) há mais de 48h é excluída
// automaticamente do catálogo/fila ativa por expiração registrada e
// reversível (status='ARCHIVED' + marcador em classification_reason).
// Sem DELETE físico: histórico permanece intacto.
//
// Referência temporal: max(verified_at) das linhas OFFICIAL_API da oferta
// em offer_price_history. Oferta nunca revalidada usa offers.created_at
// (criação/importação). O snapshot diário (DAILY_SNAPSHOT, verified_at
// NULL) NÃO conta como revalidação oficial e nunca renova o prazo.
//
// Este núcleo é puro (sem Hatchable) para ser testável; a expiração em
// lote no banco vive em lib/offer-expiry.js e o job horário em
// api/jobs/offer-expiry-48h.js. Reativação: nova revalidação oficial ≤24h
// batendo com o preço recoloca a oferta no ranking automático (modelo
// automático, 2026-12-26) ou override humano no PUT de api/data.js com
// revalidação ≤48h; publicação continua exigindo preço oficial ≤24h.

export const OFFER_EXPIRY_HOURS = 48;
export const ACTIVE_OFFER_STATUSES = ['PENDING', 'READY', 'APPROVED', 'PUBLISHED', 'SCHEDULED'];
export const EXPIRY_MARKER = 'EXPIRADA_48H_SEM_PRECO_OFICIAL';
export const DEFAULT_EXPIRY_BATCH = 1000;

export function offerExpiryReference({ lastOfficialVerifiedAt, createdAt } = {}) {
  const verified = lastOfficialVerifiedAt ? new Date(lastOfficialVerifiedAt) : null;
  if (verified && Number.isFinite(verified.getTime())) return verified;
  const created = createdAt ? new Date(createdAt) : null;
  return created && Number.isFinite(created.getTime()) ? created : null;
}

export function isOfferExpired48h(offer = {}, now = new Date()) {
  const status = String(offer.status || '').toUpperCase();
  if (!ACTIVE_OFFER_STATUSES.includes(status)) return false;
  const reference = offerExpiryReference({
    lastOfficialVerifiedAt: offer.last_official_verified_at ?? offer.lastOfficialVerifiedAt,
    createdAt: offer.created_at ?? offer.createdAt,
  });
  if (!reference) return false;
  return now.getTime() - reference.getTime() >= OFFER_EXPIRY_HOURS * 60 * 60 * 1000;
}
