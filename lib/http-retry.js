// Fetch com retry limitado + orçamento de cota + cache de leitura
// (lib/collection-quota.js). Coleta não nasce estourando 429:
// - orçamento por provedor: sem orçamento, a chamada nem sai (erro
//   COLLECTION_BUDGET_EXHAUSTED com retryAfterSeconds);
// - Retry-After (segundos ou HTTP-date) é respeitado: espera maior que
//   maxRetryAfterWaitMs NÃO vira retry após o teto — a resposta 429
//   volta intacta ao chamador para o ciclo recuar inteiro;
// - cache de leitura opcional (só GET 200, TTL curto) evita gastar cota
//   relendo o mesmo recurso.
// Assinatura antiga preservada: fetchWithRetry(url, options, settings).
import { parseRetryAfterSeconds, sharedCallBudget, sharedReadCache } from './collection-quota.js';

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function fetchWithRetry(url, options = {}, settings = {}) {
  const attempts = Math.max(1, Math.min(4, Number(settings.attempts) || 3));
  const timeoutMs = Math.max(1000, Math.min(30000, Number(settings.timeoutMs) || 12000));
  const maxRetryAfterWaitMs = Math.max(0, Math.min(60000, Number(settings.maxRetryAfterWaitMs ?? 10000) || 0));
  const doFetch = typeof settings.fetchImpl === 'function' ? settings.fetchImpl : fetch;
  const sleep = typeof settings.sleepImpl === 'function' ? settings.sleepImpl : defaultSleep;
  const method = String(options.method || 'GET').toUpperCase();
  const budget = settings.budget
    ? (typeof settings.budget.acquire === 'function' ? settings.budget : sharedCallBudget(settings.budget.provider || settings.budgetKey || 'default', settings.budget))
    : null;
  const budgetKey = settings.budgetKey || settings.budget?.key || settings.budget?.provider || 'default';
  const cache = settings.cache && method === 'GET'
    ? (typeof settings.cache.get === 'function' ? settings.cache : sharedReadCache(settings.cache.name || 'default', settings.cache))
    : null;
  const cacheKey = settings.cache?.key || String(url);

  if (cache) {
    const hit = cache.get(cacheKey);
    if (hit) return new Response(hit.body, { status: hit.status, headers: hit.headers });
  }

  for (let attempt = 0; attempt < attempts; attempt++) {
    if (budget) {
      const verdict = budget.acquire(budgetKey);
      if (!verdict.allowed) {
        throw Object.assign(
          new Error('Orçamento de chamadas do provedor esgotado nesta janela; ciclo deve recuar.'),
          { code: 'COLLECTION_BUDGET_EXHAUSTED', status: 429, retryAfterSeconds: verdict.retryAfterSeconds },
        );
      }
    }
    let response;
    try {
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const signal = options.signal && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([options.signal, timeoutSignal])
        : timeoutSignal;
      response = await doFetch(url, { ...options, signal });
    } catch (error) {
      if (attempt + 1 >= attempts) throw error;
      const base = [500, 1200, 2600][attempt] || 2600;
      await sleep(base + Math.floor(Math.random() * 400));
      continue;
    }
    if (cache && response.status === 200) {
      const body = await response.text();
      const headers = {};
      try { response.headers.forEach((value, key) => { headers[key] = value; }); } catch {}
      cache.set(cacheKey, { status: response.status, headers, body });
      return new Response(body, { status: response.status, headers });
    }
    if (!RETRYABLE.has(response.status) || attempt + 1 >= attempts) return response;
    const retryAfterSeconds = parseRetryAfterSeconds(response.headers?.get?.('retry-after'));
    if (retryAfterSeconds !== null && retryAfterSeconds * 1000 > maxRetryAfterWaitMs) {
      // Provedor pediu espera longa: respeitar é parar, não retry após o
      // teto. Resposta intacta (corpo não consumido) para o chamador
      // encerrar o ciclo com o 429 e o Retry-After originais.
      return response;
    }
    try { await response.text(); } catch {}
    const base = response.status === 429
      ? [2000, 5000, 10000][attempt] || 10000
      : [500, 1200, 2600][attempt] || 2600;
    const delay = retryAfterSeconds !== null && retryAfterSeconds > 0
      ? retryAfterSeconds * 1000
      : base + Math.floor(Math.random() * 400);
    await sleep(delay);
  }
  throw new Error('HTTP_RETRY_EXHAUSTED');
}
