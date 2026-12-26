import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { httpsUrl } from '../lib/validation.js';
import {
  applyPageSecurityHeaders,
  createKeyedRateLimiter,
  fetchPublicHttps,
  publicHttpsUrl,
  PAGE_CONTENT_SECURITY_POLICY,
  PAGE_CSP_REPORT_ONLY,
} from '../lib/security.js';

test('httpsUrl bloqueia esquemas perigosos e hosts internos', () => {
  for (const url of [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'http://example.com/produto',
    '//example.com/produto',
    'https://127.0.0.1/admin',
    'https://169.254.169.254/latest/meta-data/',
    'https://[::1]/admin',
    'https://2130706433/admin',
    'https://0x7f000001/admin',
    'https://localhost/admin',
    'https://service.internal/admin',
    'https://user:pass@example.com/produto',
    '',
    null,
  ]) assert.equal(httpsUrl(url), '', String(url));
  assert.equal(httpsUrl('https://loja.example.com.br/p/1'), 'https://loja.example.com.br/p/1');
});

test('publicHttpsUrl exige porta padrão para fetch server-side', () => {
  assert.equal(publicHttpsUrl('https://cdn.example.com:2379/img.png'), '');
  assert.equal(publicHttpsUrl('https://cdn.example.com:443/img.png'), 'https://cdn.example.com/img.png');
  assert.equal(publicHttpsUrl('https://cdn.example.com/img.png'), 'https://cdn.example.com/img.png');
});

function fakeResponse(status, headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: name => headers[name.toLowerCase()] ?? null },
    body: { cancel: async () => {} },
  };
}

test('fetchPublicHttps revalida cada redirect e bloqueia destino interno', async () => {
  const calls = [];
  const fetchImpl = async url => {
    calls.push(url);
    if (calls.length === 1) return fakeResponse(302, { location: 'https://169.254.169.254/latest/meta-data/' });
    return fakeResponse(200);
  };
  await assert.rejects(
    () => fetchPublicHttps('https://cdn.example.com/img.png', { fetchImpl }),
    error => error.code === 'PUBLIC_URL_INVALID',
  );
  assert.equal(calls.length, 1, 'não deve buscar o destino interno');
});

test('fetchPublicHttps segue redirect válido com limite de saltos', async () => {
  const fetchImpl = async url => url.includes('a.example.com')
    ? fakeResponse(301, { location: 'https://b.example.com/final.png' })
    : fakeResponse(200);
  const response = await fetchPublicHttps('https://a.example.com/img.png', { fetchImpl });
  assert.equal(response.status, 200);

  const loop = async () => fakeResponse(302, { location: 'https://a.example.com/loop.png' });
  await assert.rejects(
    () => fetchPublicHttps('https://a.example.com/img.png', { fetchImpl: loop, maxRedirects: 2 }),
    error => error.code === 'PUBLIC_URL_INVALID',
  );
});

test('headers de página: CSP compatível + report-only estrita, sem X-Frame-Options', () => {
  const headers = {};
  applyPageSecurityHeaders({ setHeader: (k, v) => { headers[k] = v; } });
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.match(headers['Content-Security-Policy'], /object-src 'none'/);
  assert.match(headers['Content-Security-Policy'], /base-uri 'self'/);
  // Embed da Hatchable preservado; XFO SAMEORIGIN quebraria o embed.
  assert.match(headers['Content-Security-Policy'], /frame-ancestors 'self' https:\/\/hatchable\.com https:\/\/\*\.hatchable\.com/);
  assert.equal(headers['X-Frame-Options'], undefined);
  // Fase F: CSP estrita aplicável — script sem unsafe-inline (hashes),
  // report-only mede a próxima meta (style-src-attr 'none').
  assert.doesNotMatch(PAGE_CONTENT_SECURITY_POLICY, /script-src[^;]*unsafe-inline/);
  assert.match(PAGE_CONTENT_SECURITY_POLICY, /script-src 'self' 'sha256-/);
  assert.doesNotMatch(PAGE_CSP_REPORT_ONLY, /unsafe-inline/);
  assert.match(PAGE_CSP_REPORT_ONLY, /script-src-attr 'none'/);
  assert.match(PAGE_CSP_REPORT_ONLY, /style-src-attr 'none'/);
});

test('todas as páginas aplicam os headers de segurança', () => {
  const pages = fs.readdirSync(new URL('../pages/', import.meta.url)).filter(name => name.endsWith('.js'));
  assert.ok(pages.length >= 9);
  for (const name of pages) {
    const source = fs.readFileSync(new URL(`../pages/${name}`, import.meta.url), 'utf8');
    assert.ok(source.includes('applyPageSecurityHeaders(res)'), name);
  }
});

test('rate limiter por chave bloqueia excesso e libera após a janela', () => {
  const check = createKeyedRateLimiter({ windowMs: 60_000, max: 2 });
  assert.equal(check('token-a', 0).allowed, true);
  assert.equal(check('token-a', 1).allowed, true);
  const blocked = check('token-a', 2);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
  assert.equal(check('token-b', 2).allowed, true, 'chaves são independentes');
  assert.equal(check('token-a', 60_001).allowed, true, 'janela nova libera');
});

test('painel e páginas validam esquema de URL dinâmica (safeUrl)', () => {
  const radar = fs.readFileSync(new URL('../public/radar.js', import.meta.url), 'utf8');
  assert.ok(radar.includes('function safeUrl(v)'));
  // Nenhum href/src dinâmico escapado sem validar esquema.
  assert.doesNotMatch(radar, /(?:href|src)="'\s*\+\s*esc\((?!safeUrl)/);
  assert.doesNotMatch(radar, /(?:href|src)='"\s*\+\s*esc\((?!safeUrl)/);
  for (const file of ['public/affiliate-intelligence.js', 'public/share-import.js',
    'pages/estudio-videos.js', 'pages/radar-video-ia.js', 'pages/shopee-video-rascunhos.js']) {
    const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.ok(source.includes('safeUrl'), file);
  }
});

test('migração RLS é deny-by-default e está marcada como aplicada em 2026-12-26', () => {
  const sql = fs.readFileSync(
    new URL('../supabase/migrations/20261225120000_rls_deny_by_default.sql', import.meta.url), 'utf8');
  assert.match(sql, /STATUS: APLICADO em 2026-12-26/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON ALL TABLES IN SCHEMA public/);
  assert.doesNotMatch(sql, /^\s*CREATE POLICY/im);
  assert.doesNotMatch(sql, /FORCE ROW LEVEL SECURITY(?! de proposito)/);
});
