import { isMedicationProduct } from './product-safety.js';

const https = value => { try { const url = new URL(String(value || '').trim()); return url.protocol === 'https:' && !url.username && !url.password; } catch { return false; } };

/**
 * Commercial attributes are descriptive, never eligibility gates.
 * Only the factual fields needed to create a truthful, attributable promotion are required.
 */
export function canEnterOfferFlow(offer = {}) {
  const title = String(offer.title || '').trim();
  const price = Number(offer.current_price ?? offer.currentPrice);
  const affiliateUrl = offer.affiliate_url ?? offer.affiliateUrl;
  if (String(offer.status || '').toUpperCase() === 'PROVIDER_RESTRICTED') return { eligible: false, reason: 'EXTERNAL_PROVIDER_POLICY_RESTRICTION' };
  if (String(offer.status || '').toUpperCase() === 'DUPLICATE_MERGED') return { eligible: false, reason: 'MERGED_INTO_CANONICAL_OFFER' };
  // Regra das 48 horas: expirada/arquivada não entra no fluxo por esta via;
  // volta automaticamente se houver nova revalidação oficial ≤24h batendo
  // com o preço (lib/autopilot.js) ou por override humano (api/data.js).
  if (['ARCHIVED', 'EXPIRED'].includes(String(offer.status || '').toUpperCase())) return { eligible: false, reason: 'OFFER_EXPIRED_48H_WITHOUT_OFFICIAL_PRICE' };
  if (String(offer.validation_status || '').toUpperCase() === 'REJECTED') return { eligible: false, reason: 'DUPLICATE_OR_DATA_INTEGRITY_RECONCILIATION_REQUIRED' };
  if (isMedicationProduct(offer)) return { eligible: false, reason: 'MEDICATION_PUBLICATION_EXCLUDED' };
  if (!title) return { eligible: false, reason: 'MISSING_TITLE' };
  if (!Number.isSafeInteger(price) || price <= 0) return { eligible: false, reason: 'MISSING_VERIFIABLE_PRICE' };
  if (!https(affiliateUrl)) return { eligible: false, reason: 'MISSING_VALID_AFFILIATE_LINK' };
  return { eligible: true, reason: null };
}