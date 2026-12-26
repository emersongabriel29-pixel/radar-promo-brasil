// Atribuição de clique + SubID determinístico (Fase D, 2026-12-26).
// O link enviado ao canal é o rastreável /api/r/<publicationId>, que registra
// click_events e redireciona ao link de afiliado oficial. Substituir esse
// link pelo afiliado direto (comportamento anterior nos canais) zerava a
// atribuição por grupo/oferta.
export const DEFAULT_ORIGIN = 'https://radar-promo-brasil.hatchable.site';

export function trackingUrl(origin, publicationId) {
  const base = String(origin || DEFAULT_ORIGIN).replace(/\/+$/, '');
  const id = String(publicationId || '').trim();
  if (!/^https:\/\//i.test(base) || !/^[0-9a-f-]{8,}$/i.test(id)) return '';
  return base + '/api/r/' + id;
}

// Troca, na mensagem pronta, o link de afiliado direto (ou um /api/r/ antigo)
// pelo link rastreável desta publicação. Sem link rastreável válido, mantém
// a mensagem original (nunca inventa URL).
export function applyTrackingToMessage(message, affiliateUrl, trackedUrl) {
  const text = String(message || '');
  const affiliate = String(affiliateUrl || '').trim();
  const tracked = String(trackedUrl || '').trim();
  if (!text || !tracked) return text;
  let out = text.replace(/https?:\/\/[^\s]+\/api\/r\/[0-9a-f-]+/gi, tracked);
  if (affiliate && out.includes(affiliate)) out = out.split(affiliate).join(tracked);
  if (!out.includes(tracked)) out = out.replace(/\s+$/, '') + '\n' + tracked;
  return out;
}

const slug = (value, max) => String(value || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-zA-Z0-9]+/g, '')
  .slice(0, max);

// SubID determinístico e compatível com a restrição alfanumérica da Shopee
// (subIds) e com u1/subid dos demais programas: RADAR + grupo + oferta.
// Mesmo grupo+oferta => mesmo SubID (conciliação repetível); grupos
// diferentes => SubIDs diferentes (atribuição por destino).
export function deterministicSubId({ group = '', offer = '' } = {}) {
  const parts = ['RADAR', slug(group, 24), slug(offer, 24)].filter(part => part.length > 3 || part === 'RADAR');
  return parts.join('').slice(0, 50);
}

export function shopeeSubIds({ group = '', offer = '', category = '' } = {}) {
  const values = ['RADAR', slug(group, 24), slug(category, 24), slug(offer, 24)]
    .filter((value, index, array) => value.length > 3 && array.indexOf(value) === index);
  return values.slice(0, 5);
}
