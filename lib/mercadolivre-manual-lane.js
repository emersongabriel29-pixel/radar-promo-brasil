// Lane manual Mercado Livre (2026-12-28, decisão Emerson "Faça").
// Entrada: links meli.la gerados no Gerador oficial de Afiliados, preço
// conferido manualmente na página de afiliados. Sem scraping, sem cookie,
// sem endpoint interno. Preço manual vale 48h (MANUAL_AFFILIATE_PAGE),
// nunca vira OFFICIAL_API.
import { moneyCents, httpsUrl, mediaUrl } from './validation.js';
import { MANUAL_AFFILIATE_PRICE_SOURCE, MANUAL_PRICE_FRESH_HOURS } from './trusted-price.js';

export const ML_MANUAL_IMPORTED_BY = 'ML_MANUAL_AFFILIATE_PAGE';
export const ML_MANUAL_SOURCE = 'MERCADO_LIVRE';
export const ML_MANUAL_MAX_ITEMS = 50;
export { MANUAL_AFFILIATE_PRICE_SOURCE, MANUAL_PRICE_FRESH_HOURS };

const txt = (v, n = 500) => String(v ?? '').trim().slice(0, n);

export function isMeliLaUrl(value) {
  const safe = httpsUrl(value, 1200);
  if (!safe) return '';
  try {
    const url = new URL(safe);
    return url.hostname.toLowerCase() === 'meli.la' && url.pathname.length > 1 ? safe : '';
  } catch { return ''; }
}

export function normalizeManualLaneItem(raw = {}, index = 0) {
  const affiliateUrl = isMeliLaUrl(raw.affiliateUrl || raw.url || raw.link);
  const title = txt(raw.title, 220);
  const currentPrice = moneyCents(raw.currentPrice ?? raw.price);
  const originalRaw = raw.originalPrice ?? raw.original;
  const originalPrice = originalRaw === null || originalRaw === undefined || originalRaw === ''
    ? null : moneyCents(originalRaw);
  const imageUrl = txt(raw.imageUrl || raw.image, 1200);
  const productUrl = txt(raw.productUrl || raw.product, 1200);
  const errors = [];
  if (!affiliateUrl) errors.push('link meli.la HTTPS gerado no Gerador oficial é obrigatório');
  if (!title) errors.push('título obrigatório');
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) errors.push('preço atual conferido obrigatório');
  if (originalPrice !== null && (!Number.isFinite(originalPrice) || originalPrice < currentPrice)) errors.push('preço anterior inválido');
  if (imageUrl && !mediaUrl(imageUrl)) errors.push('imagem HTTPS inválida');
  if (productUrl && !httpsUrl(productUrl, 1200)) errors.push('URL do produto HTTPS inválida');
  return {
    index,
    ok: errors.length === 0,
    errors,
    item: errors.length ? null : {
      affiliateUrl,
      title,
      currentPrice,
      originalPrice,
      imageUrl: imageUrl ? mediaUrl(imageUrl) : null,
      productUrl: productUrl ? httpsUrl(productUrl, 1200) : null,
      categoryId: txt(raw.categoryId, 80) || null,
      sourceCategory: txt(raw.sourceCategory, 200) || 'Página de afiliados Mercado Livre (manual)',
    },
  };
}

export function normalizeManualLaneBatch(body = {}) {
  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (!rawItems.length) return { ok: false, error: 'Informe ao menos um item da lane manual ML.', items: [], rejected: [] };
  if (rawItems.length > ML_MANUAL_MAX_ITEMS) return { ok: false, error: `Lote máximo de ${ML_MANUAL_MAX_ITEMS} itens por importação.`, items: [], rejected: [] };
  if (body.confirmedManualPrice !== true && body.confirmedManualPrice !== 'true') {
    return { ok: false, error: 'Confirme que os links foram gerados no Gerador oficial e os preços conferidos manualmente na página de afiliados.', items: [], rejected: [] };
  }
  const seen = new Set();
  const items = [];
  const rejected = [];
  rawItems.forEach((raw, index) => {
    const normalized = normalizeManualLaneItem(raw, index);
    if (!normalized.ok) { rejected.push({ index, errors: normalized.errors }); return; }
    if (seen.has(normalized.item.affiliateUrl)) { rejected.push({ index, errors: ['link meli.la duplicado no lote'] }); return; }
    seen.add(normalized.item.affiliateUrl);
    items.push(normalized.item);
  });
  return { ok: items.length > 0, error: items.length ? '' : 'Nenhum item válido no lote.', items, rejected };
}
