// Orçamento de chamadas e cache de leitura da coleta (2026-12-27).
//
// Objetivo: a coleta não nascer estourando cota (429). Três proteções,
// sem religar coleta nenhuma (os jobs continuam como estão; isto só
// limita o ritmo quando eles rodarem por ordem de Emerson):
// 1. orçamento por provedor/janela (token bucket em memória do processo):
//    estourado o orçamento, a chamada nem sai — erro tipado com
//    retryAfterSeconds para o ciclo recuar inteiro em vez de martelar;
// 2. Retry-After respeitado de verdade (segundos ou HTTP-date): espera
//    maior que o teto da requisição NÃO vira retry após 10s — a resposta
//    429 volta ao chamador e o ciclo para (ver lib/http-retry.js);
// 3. cache de leitura (só GET 200, TTL curto): leitura repetida dentro
//    do TTL não gasta cota.
//
// Núcleo puro/testável: relógio injetável, sem Hatchable, sem segredo
// (chave de orçamento/cache é nome do provedor + URL sem query sensível
// definida pelo chamador).

export function parseRetryAfterSeconds(value, now = new Date()) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return Math.min(86400, Number(raw));
  const when = Date.parse(raw);
  if (Number.isFinite(when)) {
    return Math.max(0, Math.min(86400, Math.ceil((when - new Date(now).getTime()) / 1000)));
  }
  return null;
}

// Orçamento de janela fixa por chave (provedor). Padrão conservador:
// 60 chamadas/minuto por provedor — abaixo dos limites típicos das APIs
// de marketplace e muito abaixo do ritmo que gerava 429 em rajada.
export const DEFAULT_CALL_BUDGET = Object.freeze({ maxCalls: 60, windowMs: 60000 });

export function createCallBudget({ maxCalls = DEFAULT_CALL_BUDGET.maxCalls, windowMs = DEFAULT_CALL_BUDGET.windowMs, now = () => Date.now() } = {}) {
  const limit = Math.max(1, Math.floor(Number(maxCalls) || DEFAULT_CALL_BUDGET.maxCalls));
  const window_ = Math.max(1000, Math.floor(Number(windowMs) || DEFAULT_CALL_BUDGET.windowMs));
  const buckets = new Map();
  return {
    limit,
    windowMs: window_,
    // Consome 1 chamada se houver orçamento; senão informa quando libera.
    acquire(key = 'default') {
      const at = now();
      const bucketKey = String(key || 'default').slice(0, 120);
      let bucket = buckets.get(bucketKey);
      if (!bucket || at - bucket.startedAt >= window_) {
        bucket = { startedAt: at, used: 0 };
        buckets.set(bucketKey, bucket);
      }
      if (bucket.used >= limit) {
        return {
          allowed: false,
          used: bucket.used,
          limit,
          retryAfterSeconds: Math.max(1, Math.ceil((bucket.startedAt + window_ - at) / 1000)),
        };
      }
      bucket.used += 1;
      return { allowed: true, used: bucket.used, limit, retryAfterSeconds: 0 };
    },
    peek(key = 'default') {
      const at = now();
      const bucket = buckets.get(String(key || 'default').slice(0, 120));
      if (!bucket || at - bucket.startedAt >= window_) return { used: 0, limit };
      return { used: bucket.used, limit };
    },
  };
}

// Orçamentos compartilhados por provedor (processo): todos os jobs de
// coleta do mesmo provedor dividem o mesmo teto.
const sharedBudgets = new Map();
export function sharedCallBudget(provider, options = {}) {
  const key = String(provider || 'default').slice(0, 80);
  if (!sharedBudgets.has(key)) sharedBudgets.set(key, createCallBudget(options));
  return sharedBudgets.get(key);
}

// Cache de leitura: só respostas GET 200, TTL curto, teto de entradas
// (evicção da mais antiga). Guarda status/headers/corpo texto para
// reconstruir a Response sem nova chamada.
export function createReadCache({ ttlMs = 60000, maxEntries = 200, now = () => Date.now() } = {}) {
  const ttl = Math.max(1000, Math.floor(Number(ttlMs) || 60000));
  const cap = Math.max(1, Math.floor(Number(maxEntries) || 200));
  const entries = new Map();
  return {
    ttlMs: ttl,
    get(key) {
      const entry = entries.get(String(key));
      if (!entry) return null;
      if (now() - entry.storedAt > ttl) { entries.delete(String(key)); return null; }
      return entry;
    },
    set(key, entry) {
      const cacheKey = String(key).slice(0, 500);
      entries.delete(cacheKey);
      entries.set(cacheKey, { ...entry, storedAt: now() });
      while (entries.size > cap) entries.delete(entries.keys().next().value);
    },
    get size() { return entries.size; },
  };
}

const sharedCaches = new Map();
export function sharedReadCache(name, options = {}) {
  const key = String(name || 'default').slice(0, 80);
  if (!sharedCaches.has(key)) sharedCaches.set(key, createReadCache(options));
  return sharedCaches.get(key);
}
