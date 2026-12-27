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
      AND ph48.source_type = 'OFFICIAL_API' AND ph48.verified_at IS NOT NULL),
  ${alias}.created_at) > now() - interval '${OFFER_EXPIRY_HOURS} hours')`;

// --- J6: rechecagem no disparo (DISPATCHING entregar velha) ---
// Decisão PENDENTE de Emerson (auditoria J2–J10): hoje o claim exige preço
// oficial ≤24h, mas depois do claim (DISPATCHING) não há rechecagem antes
// do envio; se o preço cruzar 24h/48h entre claim e envio, entrega velha.
// Preparado atrás de configuração, SEM mudar o modelo sem ordem dele:
//   radar_dispatch_recheck_stale = 'off'     (padrão: comportamento atual)
//                                | 'observe' (envia, mas registra alerta)
//                                | 'block'   (não envia; volta a RETRY)
// A decisão exata para Emerson: ligar 'observe' ou 'block' — e, em 'block',
// se item velho deve aguardar revalidação em RETRY (implementado) ou ser
// cancelado de vez. Padrão 'off' preserva o modelo atual até ele decidir.
export const DISPATCH_RECHECK_CONFIG = 'radar_dispatch_recheck_stale';
export const DISPATCH_RECHECK_MODES = ['off', 'observe', 'block'];

export function parseDispatchRecheckConfig(raw) {
  // Bloqueio por decisão de Emerson (2026-12-27): DISPATCHING velho não
  // entrega. Configuração nenhuma volta para off/observe sem nova decisão.
  void raw;
  return { mode: 'block' };
}

// Plano puro da rechecagem para um item já em DISPATCHING. Mensagem sem
// oferta (content_type MESSAGE/recorrência) nunca é bloqueada por preço.
export function planDispatchRecheck(item = {}, config = {}, now = new Date()) {
  const { mode } = parseDispatchRecheckConfig(config?.mode ?? config);
  if (!item.offerId && !item.offer_id) {
    return { action: 'send', mode, reason: 'NO_OFFER', stale48h: false, priceFresh24h: true };
  }
  const status = String(item.offerStatus || item.status || 'APPROVED').toUpperCase();
  const reference = offerExpiryReference({
    lastOfficialVerifiedAt: item.lastOfficialVerifiedAt ?? item.last_official_verified_at,
    createdAt: item.offerCreatedAt ?? item.created_at,
  });
  const ageMs = reference ? now.getTime() - reference.getTime() : null;
  const stale48h = ageMs !== null && ageMs >= OFFER_EXPIRY_HOURS * 60 * 60 * 1000;
  const verifiedAt = item.lastOfficialVerifiedAt ?? item.last_official_verified_at;
  const verifiedMs = verifiedAt ? new Date(verifiedAt).getTime() : NaN;
  const priceFresh24h = Number.isFinite(verifiedMs)
    && now.getTime() - verifiedMs <= 24 * 60 * 60 * 1000 && verifiedMs <= now.getTime()
    && ['APPROVED', 'PUBLISHED'].includes(status);
  const stale = stale48h || !priceFresh24h;
  if (!stale) return { action: 'send', mode, reason: 'FRESH', stale48h, priceFresh24h };
  const reason = stale48h ? 'STALE_48H_WITHOUT_OFFICIAL_PRICE' : 'OFFICIAL_PRICE_OLDER_THAN_24H';
  if (mode === 'block') return { action: 'defer', mode, reason, stale48h, priceFresh24h };
  if (mode === 'observe') return { action: 'send_observe', mode, reason, stale48h, priceFresh24h };
  return { action: 'send', mode, reason, stale48h, priceFresh24h };
}
