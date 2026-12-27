import { httpsUrl } from './validation.js';

// Fase F (2026-12-26): hashes SHA-256 dos blocos inline estáticos que
// restam nas páginas (script/style sem interpolação). Com hash na CSP, o
// bloco exato executa e qualquer outro inline é bloqueado — sem
// 'unsafe-inline' em script. Se editar um bloco inline, atualize o hash:
// tests/csp-fase-f.test.mjs recalcula e falha apontando o arquivo.
export const INLINE_SCRIPT_HASHES = [
  "'sha256-jgjGNAeNgxWdFiXVCqZe21BQQhJNhUzWRLrV/xCtgE8='", // pages/estudio-videos.js
  "'sha256-6aYjoi+Ja9XM2rHzjEhxgnFMt71WX/SP7drjoluB/E8='", // pages/radar-video-ia.js
  "'sha256-LZAjC+96XWWH5BzPR6uVcLWT6vNaOodo9wLY0VV8CUU='", // pages/shopee-video-rascunhos.js
];
export const INLINE_STYLE_HASHES = [
  "'sha256-+N0kELCHRDldD1rrARYMpIwjXTY3MOlnZce2BDMCnUc='", // pages/estudio-videos.js
  "'sha256-/Qrla+EzP8g/s+asfVuQEZsGPHmdIdjFsULy63E+8yE='", // pages/radar-video-ia.js
  "'sha256-OzTK+FM519ua/JcaBFlnSqQL8wceLjzFjUTeUaCZ/Lg='", // pages/shopee-video-rascunhos.js
  "'sha256-UYjgzM5n2AkIFKOKl6vx6Q6iXiSxlaGZ7sO4VuCxyGo='", // pages/links.js
];
// Resíduo documentado: style-src-attr 'unsafe-inline' continua necessário
// porque o painel gera style="" em strings de innerHTML (36 ocorrências em
// public/radar.js, ex.: larguras dinâmicas) e páginas têm style="" fixo.
// Atributo de estilo não executa script; o risco residual é defacement via
// XSS já existente, mitigado por script-src estrito. A meta
// style-src-attr 'none' vai em report-only até migrar para classes/CSSOM.
export function strictContentSecurityPolicy(frameAncestors) {
  return "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors " + frameAncestors +
    "; form-action 'self'; script-src 'self' " + INLINE_SCRIPT_HASHES.join(' ') +
    "; script-src-attr 'none'; style-src-elem 'self' https://fonts.googleapis.com " + INLINE_STYLE_HASHES.join(' ') +
    "; style-src-attr 'unsafe-inline'; font-src 'self' https://fonts.gstatic.com" +
    "; img-src 'self' https: data: blob:; media-src 'self' https: blob:; connect-src 'self' https:; worker-src 'self' blob:";
}


export function parseTrustProxyHops(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const normalized = String(value).trim();
  if (!/^(0|[1-9]\d*)$/.test(normalized)) {
    throw new Error('TRUST_PROXY_HOPS deve ser um inteiro não negativo.');
  }
  const hops = Number(normalized);
  if (!Number.isSafeInteger(hops)) {
    throw new Error('TRUST_PROXY_HOPS deve ser um inteiro não negativo dentro do limite seguro.');
  }
  return hops;
}


export function requestKey(req){
  const member=String(req?.member?.id||'').trim();
  const ip=String(req?.ip||req?.socket?.remoteAddress||req?.connection?.remoteAddress||'unknown').trim();
  return member?member+'|'+ip:ip;
}

export function createRateLimiter({windowMs=60_000,max=180}={}){
  const buckets=new Map();
  return function rateLimit(req,res,next){
    const now=Date.now(),key=requestKey(req);
    let bucket=buckets.get(key);
    if(!bucket||now-bucket.startedAt>=windowMs)bucket={startedAt:now,count:0};
    bucket.count+=1;buckets.set(key,bucket);
    if(buckets.size>5000)for(const [k,v] of buckets)if(now-v.startedAt>=windowMs)buckets.delete(k);
    const remaining=Math.max(0,max-bucket.count);
    const reset=Math.ceil((bucket.startedAt+windowMs-now)/1000);
    res.setHeader('X-RateLimit-Limit',String(max));
    res.setHeader('X-RateLimit-Remaining',String(remaining));
    res.setHeader('X-RateLimit-Reset',String(reset));
    if(bucket.count>max){
      res.setHeader('Retry-After',String(reset));
      return res.status(429).json({error:'Limite temporário de requisições atingido.',retryAfterSeconds:reset});
    }
    next();
  };
}

export function applySecurityHeaders(res,{production=false,api=false}={}){
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','SAMEORIGIN');
  res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy','camera=(),microphone=(),geolocation=()');
  res.setHeader('Content-Security-Policy', strictContentSecurityPolicy("'self'"));
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');
  if(api)res.setHeader('Cache-Control','no-store');
  if(production)res.setHeader('Strict-Transport-Security','max-age=31536000; includeSubDomains');
}
// --- Fase 1 (2026-12-25): proteções compatíveis com o runtime Hatchable ---
// Tudo abaixo é JavaScript puro (sem node:*): o isolated-vm da Hatchable
// rejeita node:https/node:dns, então o pinning anti-SSRF de
// lib/network-guard.js continua existindo só no standalone. Aqui ficam as
// defesas viáveis em produção: validação de URL/host literal, redirect
// manual revalidado a cada salto e timeout. Resolução DNS/rebinding e
// egress para rede privada dependem da plataforma (ver
// docs/SEGURANCA-FASE1-2026-12-25.md).

export function publicHttpsUrl(value) {
  const safe = httpsUrl(value);
  if (!safe) return '';
  try {
    const url = new URL(safe);
    // Fetch server-side só na porta padrão: porta alternativa em host
    // público é vetor clássico de SSRF contra serviços expostos.
    if (url.port && url.port !== '443') return '';
    return url.toString();
  } catch { return ''; }
}

export async function fetchPublicHttps(value, { fetchImpl = fetch, timeoutMs = 8000, maxRedirects = 3, headers = undefined } = {}) {
  let url = publicHttpsUrl(value);
  if (!url) throw Object.assign(new Error('URL HTTPS pública inválida.'), { code: 'PUBLIC_URL_INVALID' });
  for (let redirects = 0; ; redirects++) {
    const response = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get('location') || '';
    try { await response.body?.cancel(); } catch {}
    let next = '';
    try { next = publicHttpsUrl(new URL(location, url).toString()); } catch {}
    if (!next || redirects >= maxRedirects) {
      throw Object.assign(new Error('Redirecionamento para destino não permitido.'), { code: 'PUBLIC_URL_INVALID' });
    }
    url = next;
  }
}

// Limitador por chave em memória, sem Express: defesa em profundidade em
// rotas públicas caras. Em runtime serverless o estado é por instância
// aquecida (não é garantia global); o limite autoritativo continua sendo
// o da plataforma/contagem no banco onde já existe.
export function createKeyedRateLimiter({ windowMs = 60_000, max = 30 } = {}) {
  const buckets = new Map();
  return function check(key, now = Date.now()) {
    const id = String(key || 'unknown');
    let bucket = buckets.get(id);
    if (!bucket || now - bucket.startedAt >= windowMs) bucket = { startedAt: now, count: 0 };
    bucket.count += 1;
    buckets.set(id, bucket);
    if (buckets.size > 5000) for (const [k, v] of buckets) if (now - v.startedAt >= windowMs) buckets.delete(k);
    const retryAfterSeconds = Math.max(1, Math.ceil((bucket.startedAt + windowMs - now) / 1000));
    return { allowed: bucket.count <= max, remaining: Math.max(0, max - bucket.count), retryAfterSeconds };
  };
}

// CSP estrita aplicável (Fase F): script sem unsafe-inline (hashes dos
// blocos inline estáticos), handlers inline bloqueados, style element
// por hash; só style-src-attr mantém unsafe-inline (resíduo acima).
// frame-ancestors preserva o embed da Hatchable observado em produção;
// sem X-Frame-Options pelo mesmo motivo. O report-only agora mede a
// próxima meta: style-src-attr 'none'.
export const PAGE_CONTENT_SECURITY_POLICY = strictContentSecurityPolicy("'self' https://hatchable.com https://*.hatchable.com");
export const PAGE_CSP_REPORT_ONLY = PAGE_CONTENT_SECURITY_POLICY.replace("style-src-attr 'unsafe-inline'", "style-src-attr 'none'");

export function applyPageSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(),microphone=(),geolocation=()');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Content-Security-Policy', PAGE_CONTENT_SECURITY_POLICY);
  res.setHeader('Content-Security-Policy-Report-Only', PAGE_CSP_REPORT_ONLY);
}

// Chave de rate limit para rotas públicas sem conta: primeiro IP do
// X-Forwarded-For (a plataforma é o proxy; valor forjável pelo cliente
// direto, por isso é defesa em profundidade por instância, não garantia
// global — mesmo limite documentado em createKeyedRateLimiter).
export function publicClientKey(req) {
  const forwarded = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = forwarded || String(req?.ip || req?.socket?.remoteAddress || 'unknown').trim();
  return ip.slice(0, 64) || 'unknown';
}

// Aplica o limitador e responde 429 quando excede. Retorna true se a
// requisição pode seguir.
export function enforcePublicRateLimit(limiter, req, res, suffix = '') {
  const limit = limiter(publicClientKey(req) + suffix);
  if (limit.allowed) return true;
  res.setHeader('Retry-After', String(limit.retryAfterSeconds));
  // J4: 429 é 'unavailable', nunca catálogo vazio — cliente distingue pelo
  // status/code e respeita retryAfterSeconds em vez de mostrar zero ofertas.
  res.status(429).json({ error: 'Limite temporário de requisições atingido.', status: 'unavailable', code: 'RATE_LIMITED', retryAfterSeconds: limit.retryAfterSeconds });
  return false;
}
