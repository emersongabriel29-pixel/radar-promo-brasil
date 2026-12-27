// Política de mídia inválida (porta única de política, 2026-12-27).
//
// Decisão segura registrada: oferta (content_type PROMOTION) SEM mídia
// válida NÃO é entregue como texto. O antigo "text fallback" dos
// entregadores Telegram/WhatsApp canal foi removido: mídia inválida barra
// a oferta. Mensagem manual (content_type MESSAGE, recorrência) não tem
// mídia e não é afetada.
//
// Classificação:
// - permanente: URL inválida, imagem inexistente (404/410), tipo não
//   suportado, tamanho inválido, arquivo recusado pelo provedor
//   (wrong file identifier / file is too big / photo_invalid). Retry não
//   conserta: destino final FAILED terminal, registrado com o código.
// - transitório: falha de download/storage, 429/5xx do CDN. Retry com
//   espera crescente e teto próprio (MEDIA_MAX_ATTEMPTS), depois FAILED
//   terminal registrado — nunca RETRY +6h sem teto recirculando.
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

// Validação ANTES de enfileirar/claimar: promoção exige imagem direta
// válida ou chave de storage válida. Sem isso, a oferta não entra na fila
// (fica PENDING reranqueando/expirando em 48h) em vez de nascer morta ou
// sair como texto.
export function validateOfferMedia({ contentType = 'PROMOTION', imageUrl = '', imageStorageKey = '' } = {}) {
  if (String(contentType || 'PROMOTION').toUpperCase() === 'MESSAGE') {
    return { valid: true, code: 'MEDIA_NOT_REQUIRED', permanent: false };
  }
  if (isValidImageStorageKey(imageStorageKey)) {
    return { valid: true, code: 'MEDIA_STORAGE_KEY', permanent: false };
  }
  const url = clean(imageUrl);
  if (!url) return { valid: false, code: 'MEDIA_MISSING', permanent: true };
  if (directImageUrl(url)) return { valid: true, code: 'MEDIA_DIRECT_URL', permanent: false };
  return { valid: false, code: 'MEDIA_URL_INVALID', permanent: true };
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
// INCLUINDO a atual (claim incrementa attempts). Permanente ou teto
// atingido => FAILED terminal registrado (DLQ lógica, sem recircular e
// sem fallback texto). Transitório dentro do teto => RETRY com espera.
export function planMediaFailure({ error, attempts = 1 } = {}) {
  const { kind, code } = classifyMediaError(error);
  const made = Math.max(1, Math.floor(Number(attempts) || 1));
  if (kind === 'permanent' || made >= MEDIA_MAX_ATTEMPTS) {
    return {
      status: 'FAILED',
      terminal: true,
      kind: kind === 'not-media' ? 'permanent' : kind,
      code: code || 'MEDIA_INVALID',
      reason: (kind === 'permanent' ? 'MEDIA_INVALID_TERMINAL: ' : 'MEDIA_RETRY_EXHAUSTED: ') + (code || 'MEDIA_INVALID'),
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
