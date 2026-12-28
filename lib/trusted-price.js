// Fontes de preço aceitas para publicação (2026-12-28).
// OFFICIAL_API: API oficial, fresco por 24h.
// MANUAL_AFFILIATE_PAGE: preço conferido manualmente na página oficial de
// afiliados do Mercado Livre e importado com link meli.la gerado lá.
// Não é OFFICIAL_API e nunca é rotulado como tal; vale por 48h e depois
// expira sem revalidação manual nova ou oficial.
export const OFFICIAL_PRICE_SOURCE = 'OFFICIAL_API';
export const MANUAL_AFFILIATE_PRICE_SOURCE = 'MANUAL_AFFILIATE_PAGE';
export const TRUSTED_PRICE_SOURCES = [OFFICIAL_PRICE_SOURCE, MANUAL_AFFILIATE_PRICE_SOURCE];
export const MANUAL_PRICE_FRESH_HOURS = 48;

export function trustedPriceFreshSql(alias = 'ph') {
  return `((${alias}.source_type='OFFICIAL_API' AND ${alias}.verified_at>=now()-interval '24 hours')
    OR (${alias}.source_type='MANUAL_AFFILIATE_PAGE' AND ${alias}.verified_at>=now()-interval '48 hours'))
    AND ${alias}.verified_at<=now()`;
}

export function trustedPriceSourceSql(alias = 'ph') {
  return `${alias}.source_type IN ('OFFICIAL_API','MANUAL_AFFILIATE_PAGE') AND ${alias}.verified_at IS NOT NULL`;
}

// EXISTS da última linha confiável (oficial ou manual) batendo com o preço
// atual e ainda fresca na janela da sua fonte. Divergência mais recente
// em qualquer fonte confiável bloqueia preço antigo.
export function trustedPriceExistsSql({ offerAlias = 'o', accountExpr = null, offerIdExpr = null } = {}) {
  const account = accountExpr || `${offerAlias}.account_id`;
  const offerId = offerIdExpr || `${offerAlias}.id`;
  return `EXISTS(SELECT 1 FROM offer_price_history ph
    JOIN offers trusted_offer ON trusted_offer.id=ph.offer_id AND trusted_offer.account_id=ph.account_id
    WHERE ph.account_id=${account} AND ph.offer_id=${offerId}
      AND ${trustedPriceSourceSql('ph')}
      AND ${trustedPriceFreshSql('ph')}
      AND ph.price=trusted_offer.current_price
      AND ph.original_price IS NOT DISTINCT FROM trusted_offer.original_price
      AND ph.verified_at=(SELECT MAX(ph2.verified_at) FROM offer_price_history ph2
        WHERE ph2.account_id=ph.account_id AND ph2.offer_id=ph.offer_id
          AND ph2.source_type IN ('OFFICIAL_API','MANUAL_AFFILIATE_PAGE')
          AND ph2.verified_at IS NOT NULL))`;
}
