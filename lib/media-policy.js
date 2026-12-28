// Política de mídia inválida (porta única de política, 2026-12-27).
//
// Decisão de Emerson (2026-12-27 22:04): mídia inválida CAI PRA TEXTO.
// O fallback só usa campos revalidados da oferta ATUAL (título, preço,
// link afiliado/cupom HTTPS — validateTextFallbackFields), reconstruídos
// na entrega; nunca herda texto/link da publicação/oferta que caiu.
// Mensagem manual (MESSAGE) não tem mídia e não é afetada.
//
// Classificação:
// - permanente: URL inválida, imagem inexistente (404/410), tipo não
//   suportado, tamanho inválido, arquivo recusado pelo provedor
//   (wrong file identifier / file is too big / photo_invalid). Retry não
//   conserta: fallback texto imediato, registrado com o código.
// - transitório: falha de download/storage, 429/5xx do CDN. Retry de
//   mídia com espera crescente e teto 3 (MEDIA_MAX_ATTEMPTS) ANTES do
//   fallback; esgotado, cai pra texto registrado — nunca RETRY sem teto.
//
// Núcleo puro (sem Hatchable) para ser testável; a validação de URL reusa
// directImageUrl (lib/validation.js), a mesma regra de imagem direta.
import { directImageUrl } from './validation.js';

export const MEDIA_MAX_ATTEMPTS = 3;
// Espera entre retries de mídia transitória: 15min, 1h, 6h (teto).
export const MEDIA_RETRY_DELAYS_SECONDS = Object.freeze([900, 3600, 21600]);

export const MEDIA_PERMANENT_CODES = Object.freeze([
  'MEDIA_URL_INVALID',
  'MEDIA_IMAGE_NOT_FOUND',
  'MEDIA_TYPE_UNSUPPORTED',
  'MEDIA_SIZE_INVALID',
  'MEDIA_MISSING',
]);
export const MEDIA_TRANSIENT_CODES = Object.freeze([
  'MEDIA_FETCH_FAILED',
  'MEDIA_STORAGE_FAILED',
]);

const clean = (value, max = 1200) => String(value ?? '').trim().slice(0, max);

// Chave de storage aceita: caminho interno sem travessia, com extensão de
// imagem conhecida (offer-images/<conta>/<oferta>.jpg, products/...).
export function isValidImageStorageKey(value) {
  const key = clean(value, 500);
  return /^[A-Za-z0-9][A-Za-z0-9._/-]*\.(?:png|jpe?g|webp|gif|avif|bmp)$/i.test(key)
    && !key.includes('..') && !key.includes('//');
}

// Validação ANTES de enfileirar/claimar: imagem direta/storage válida
// entrega com foto; inválida/ausente NÃO barra — marca fallback texto
// (a porta única registra e os tetos/freio continuam valendo).
export function validateOfferMedia({ contentType = 'PROMOTION', imageUrl = '', imageStorageKey = '' } = {}) {
  if (String(contentType || 'PROMOTION').toUpperCase() === 'MESSAGE') {
    return { valid: true, code: 'MEDIA_NOT_REQUIRED', permanent: false };
  }
  if (isValidImageStorageKey(imageStorageKey)) {
    return { valid: true, code: 'MEDIA_STORAGE_KEY', permanent: false };
  }
  const url = clean(imageUrl);
  if (!url) return { valid: false, code: 'MEDIA_MISSING', permanent: true, fallback: 'text' };
  if (directImageUrl(url)) return { valid: true, code: 'MEDIA_DIRECT_URL', permanent: false };
  return { valid: false, code: 'MEDIA_URL_INVALID', permanent: true, fallback: 'text' };
}

// Campos do fallback: SOMENTE da oferta atual revalidada no disparo
// (preço oficial <=24h já é garantido pelo DISPATCHING block). Texto e
// link herdados da publicação que caiu nunca entram aqui.
export function validateTextFallbackFields({ title = '', currentPrice = 0, affiliateUrl = '', couponUrl = '' } = {}) {
  const https = (v) => { try { const u = new URL(clean(v)); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };
  const fields = {
    title: clean(title, 300),
    currentPrice: Number(currentPrice) || 0,
    affiliateUrl: clean(affiliateUrl),
    couponUrl: clean(couponUrl),
  };
  if (!fields.title) return { valid: false, code: 'TEXT_FALLBACK_TITLE_MISSING', fields };
  if (!(fields.currentPrice > 0)) return { valid: false, code: 'TEXT_FALLBACK_PRICE_INVALID', fields };
  if (!https(fields.affiliateUrl)) return { valid: false, code: 'TEXT_FALLBACK_LINK_INVALID', fields };
  if (fields.couponUrl && !https(fields.couponUrl)) fields.couponUrl = '';
  return { valid: true, code: 'TEXT_FALLBACK_FIELDS_OK', fields };
}

export function classifyMediaError(error) {
  const code = clean(error?.code, 80).toUpperCase();
  const status = Number(error?.status) || 0;
  const message = String(error?.message || '');
  if (MEDIA_PERMANENT_CODES.includes(code)) return { kind: 'permanent', code };
  if (MEDIA_TRANSIENT_CODES.includes(code)) return { kind: 'transient', code };
  if (status === 404 || status === 410) return { kind: 'permanent', code: 'MEDIA_IMAGE_NOT_FOUND' };
  if (status === 429 || status >= 500) return { kind: 'transient', code: 'MEDIA_FETCH_FAILED' };
  // Recusas de arquivo do provedor de entrega (Telegram/WhatsApp): o
  // arquivo em si é o problema, reenviar o mesmo não resolve.
  if (/wrong file identifier|file is too big|photo_invalid|image_process_failed|media_invalid|unsupported media|failed to get http url content/i.test(message)) {
    return { kind: 'permanent', code: 'MEDIA_TYPE_UNSUPPORTED' };
  }
  if (code.startsWith('MEDIA_')) return { kind: 'transient', code };
  return { kind: 'not-media', code: code || null };
}

export const isMediaError = (error) => classifyMediaError(error).kind !== 'not-media';

// Plano de destino de uma falha de mídia. attempts = tentativas já feitas
// INCLUINDO a atual. Permanente => fallback texto já (retry não conserta).
// Transitório: RETRY com espera até o teto de 3 tentativas de mídia;
// esgotado => fallback texto. Fallback não é FAILED nem recircula.
export function planMediaFailure({ error, attempts = 1 } = {}) {
  const { kind, code } = classifyMediaError(error);
  const made = Math.max(1, Math.floor(Number(attempts) || 1));
  if (kind === 'permanent' || made >= MEDIA_MAX_ATTEMPTS) {
    return {
      status: 'TEXT_FALLBACK',
      terminal: false,
      fallback: 'text',
      kind: kind === 'not-media' ? 'permanent' : kind,
      code: code || 'MEDIA_INVALID',
      reason: (kind === 'permanent' ? 'MEDIA_TEXT_FALLBACK: ' : 'MEDIA_RETRY_EXHAUSTED_TEXT_FALLBACK: ') + (code || 'MEDIA_INVALID'),
      nextAttemptSeconds: null,
      maxAttempts: MEDIA_MAX_ATTEMPTS,
    };
  }
  const delay = MEDIA_RETRY_DELAYS_SECONDS[Math.min(made - 1, MEDIA_RETRY_DELAYS_SECONDS.length - 1)];
  return {
    status: 'RETRY',
    terminal: false,
    kind,
    code,
    reason: 'MEDIA_TRANSIENT_RETRY: ' + code,
    nextAttemptSeconds: delay,
    maxAttempts: MEDIA_MAX_ATTEMPTS,
  };
}
