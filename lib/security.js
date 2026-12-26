import { httpsUrl } from './validation.js';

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
  res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' https: data: blob:; connect-src 'self' https:");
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

// CSP compatível com as páginas atuais (script/style inline nas páginas
// de vídeo e style="" no painel). frame-ancestors preserva o embed da
// Hatchable observado em produção; sem X-Frame-Options pelo mesmo motivo.
// A CSP estrita (sem unsafe-inline) vai em report-only até as páginas
// inline migrarem — ela não bloqueia nada, só registra violações.
export const PAGE_CONTENT_SECURITY_POLICY = "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self' https://hatchable.com https://*.hatchable.com; form-action 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' https: data: blob:; media-src 'self' https: blob:; connect-src 'self' https:; worker-src 'self' blob:";
export const PAGE_CSP_REPORT_ONLY = "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self' https://hatchable.com https://*.hatchable.com; form-action 'self'; script-src 'self'; script-src-attr 'none'; style-src 'self' https://fonts.googleapis.com; style-src-attr 'none'; font-src 'self' https://fonts.gstatic.com; img-src 'self' https: data: blob:; media-src 'self' https: blob:; connect-src 'self' https:; worker-src 'self' blob:";

export function applyPageSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(),microphone=(),geolocation=()');
  res.setHeader('Content-Security-Policy', PAGE_CONTENT_SECURITY_POLICY);
  res.setHeader('Content-Security-Policy-Report-Only', PAGE_CSP_REPORT_ONLY);
}
