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

// --- J6: filtro de expiração na LEITURA (2026-12-27) ---
// O cron do minuto 23 arquiva em lote, mas entre o vencimento e o cron a
// oferta >48h sem revalidação não pode aparecer em catálogo/fila/feed nem
// ocupar a cabeça do seletor. Estas funções são a mesma regra aplicada na
// leitura: visível somente se a referência (última revalidação oficial ou
// criação) tiver menos de 48h. Fronteira igual ao SQL do cron:
// 47h59 visível, 48h00 expirada/oculta, 48h30 oculta.
export function isOfferVisible48h(offer = {}, now = new Date()) {
  const status = String(offer.status || '').toUpperCase();
  if (!ACTIVE_OFFER_STATUSES.includes(status)) return false;
  return !isOfferExpired48h(offer, now);
}

// Fragmento SQL equivalente (alias da tabela offers). Referência =
// max(verified_at OFFICIAL_API) ou created_at; visível se > now()-48h.
// Usar em leituras de catálogo/fila/feed/seletor onde o cron ainda não
// arquivou. Não substitui o cron (que registra a expiração reversível).
export const notExpired48hSql = (alias = 'o') => `(COALESCE(
  (SELECT max(ph48.verified_at) FROM offer_price_history ph48
    WHERE ph48.account_id = ${alias}.account_id AND ph48.offer_id = ${alias}.id
      AND ph48.source_type IN ('OFFICIAL_API','MANUAL_AFFILIATE_PAGE') AND ph48.verified_at IS NOT NULL),
  ${alias}.created_at) > now() - interval '${OFFER_EXPIRY_HOURS} hours')`;

// --- J6 + pacote Stitch/Emerson: rechecagem no disparo (DISPATCHING) ---
// Block fixo por decisão de Emerson (2026-12-27): item velho não entrega.
// Fronteira 24h consistente em todo o sistema: preço oficial verificado
// há exatamente 24h00 ainda é fresco (≤24h, inclusivo; SQL usa
// verified_at >= now()-24h AND verified_at <= now()); 24h00+1ms não é.
// RETRY não vira zumbi: sem caminho de recuperação, a ação é 'cancel'
// (terminal CANCELLED com motivo), não RETRY eterno —
//   * PROMOTION sem oferta (offer_id nulo ou oferta inexistente);
//   * oferta ARCHIVED/REJECTED (ou outro status terminal fora do fluxo);
//   * expirada nas 48h sem revalidação (incl. nunca revalidada vencida);
//   * preço divergente sem caminho: a revalidação oficial mais recente
//     não bate com o preço da oferta E já passou de 24h da última
//     revalidação que batia (ou nunca bateu) — revalidar de novo só
//     confirmaria o preço novo, não o da publicação; a oferta precisa
//     voltar pelo ranking com preço atualizado, não por este item.
// Com caminho (preço oficial >24h mas <48h e última oficial batendo, ou
// nunca revalidada ainda dentro das 48h), 'defer' = RETRY aguardando
// revalidação. Mensagem sem oferta (MESSAGE/recorrência) nunca é
// bloqueada por preço. Nunca revalidada tem motivo próprio.
export const DISPATCH_RECHECK_CONFIG = 'radar_dispatch_recheck_stale';
export const DISPATCH_RECHECK_MODES = ['off', 'observe', 'block'];
export const OFFICIAL_PRICE_FRESH_HOURS = 24;
export const MANUAL_PRICE_FRESH_HOURS = 48;

export function parseDispatchRecheckConfig(raw) {
  // Bloqueio por decisão de Emerson (2026-12-27): DISPATCHING velho não
  // entrega. Configuração nenhuma volta para off/observe sem nova decisão.
  void raw;
  return { mode: 'block' };
}

const TERMINAL_OFFER_STATUSES = ['ARCHIVED', 'REJECTED', 'DUPLICATE_MERGED', 'PROVIDER_RESTRICTED'];

// Plano puro da rechecagem para um item já em DISPATCHING.
// item: { offerId, contentType, offerExists, offerStatus,
//   lastOfficialVerifiedAt (última que BATE com o preço atual),
//   latestOfficialVerifiedAt (última oficial qualquer),
//   latestOfficialPriceMatches (bool|null), offerCreatedAt }
export function planDispatchRecheck(item = {}, config = {}, now = new Date()) {
  const { mode } = parseDispatchRecheckConfig(config?.mode ?? config);
  const contentType = String(item.contentType || item.content_type || '').toUpperCase();
  const hasOffer = Boolean(item.offerId || item.offer_id);
  if (!hasOffer) {
    if (contentType === 'PROMOTION') {
      return { action: 'cancel', mode, reason: 'PROMOTION_WITHOUT_OFFER', stale48h: false, priceFresh24h: false, terminal: true };
    }
    return { action: 'send', mode, reason: 'NO_OFFER', stale48h: false, priceFresh24h: true, terminal: false };
  }
  if (item.offerExists === false) {
    return { action: 'cancel', mode, reason: 'OFFER_NOT_FOUND', stale48h: false, priceFresh24h: false, terminal: true };
  }
  const status = String(item.offerStatus || item.status || 'APPROVED').toUpperCase();
  if (TERMINAL_OFFER_STATUSES.includes(status)) {
    return { action: 'cancel', mode, reason: 'OFFER_' + status, stale48h: status === 'ARCHIVED', priceFresh24h: false, terminal: true };
  }
  const matchingAt = item.lastOfficialVerifiedAt ?? item.last_official_verified_at ?? null;
  const latestAt = item.latestOfficialVerifiedAt ?? item.latest_official_verified_at ?? matchingAt;
  const neverRevalidated = !latestAt || !Number.isFinite(new Date(latestAt).getTime());
  const reference = offerExpiryReference({
    lastOfficialVerifiedAt: latestAt,
    createdAt: item.offerCreatedAt ?? item.created_at,
  });
  const ageMs = reference ? now.getTime() - reference.getTime() : null;
  const stale48h = ageMs !== null && ageMs >= OFFER_EXPIRY_HOURS * 60 * 60 * 1000;
  const matchingMs = matchingAt ? new Date(matchingAt).getTime() : NaN;
  const priceSourceType = String(item.priceSourceType || item.price_source_type || item.latestPriceSourceType || 'OFFICIAL_API').toUpperCase();
  const freshHours = priceSourceType === 'MANUAL_AFFILIATE_PAGE' ? MANUAL_PRICE_FRESH_HOURS : OFFICIAL_PRICE_FRESH_HOURS;
  const priceFresh24h = Number.isFinite(matchingMs)
    && matchingMs <= now.getTime()
    && now.getTime() - matchingMs <= freshHours * 60 * 60 * 1000
    && ['APPROVED', 'PUBLISHED'].includes(status);
  const latestMsEarly = latestAt ? new Date(latestAt).getTime() : NaN;
  if (item.latestOfficialPriceMatches === false && Number.isFinite(latestMsEarly)
    && (!Number.isFinite(matchingMs) || latestMsEarly > matchingMs)) {
    return { action: 'cancel', mode, reason: 'OFFICIAL_PRICE_DIVERGED_NO_PATH', stale48h, priceFresh24h, terminal: true };
  }
  if (priceFresh24h && !stale48h) {
    return { action: 'send', mode, reason: 'FRESH', stale48h, priceFresh24h, terminal: false };
  }
  if (stale48h) {
    return { action: 'cancel', mode, reason: neverRevalidated ? 'NEVER_REVALIDATED_EXPIRED_48H' : 'STALE_48H_WITHOUT_OFFICIAL_PRICE', stale48h, priceFresh24h, terminal: true };
  }
  if (!['APPROVED', 'PUBLISHED'].includes(status)) {
    // PENDING/READY/etc. ainda podem ser aprovadas pelo ranking: aguarda.
    return { action: 'defer', mode, reason: 'OFFER_NOT_APPROVED_' + status, stale48h, priceFresh24h, terminal: false };
  }
  if (neverRevalidated) {
    return { action: 'defer', mode, reason: 'NEVER_REVALIDATED_OFFICIAL_PRICE', stale48h, priceFresh24h, terminal: false };
  }
  const latestMs = new Date(latestAt).getTime();
  const divergent = item.latestOfficialPriceMatches === false
    || (Number.isFinite(latestMs) && (!Number.isFinite(matchingMs) || latestMs > matchingMs));
  if (divergent && (!Number.isFinite(matchingMs)
    || now.getTime() - matchingMs > freshHours * 60 * 60 * 1000)) {
    return { action: 'cancel', mode, reason: 'OFFICIAL_PRICE_DIVERGED_NO_PATH', stale48h, priceFresh24h, terminal: true };
  }
  return { action: 'defer', mode, reason: 'OFFICIAL_PRICE_OLDER_THAN_24H', stale48h, priceFresh24h, terminal: false };
}
