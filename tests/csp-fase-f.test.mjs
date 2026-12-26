import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  INLINE_SCRIPT_HASHES, INLINE_STYLE_HASHES, PAGE_CONTENT_SECURITY_POLICY,
  applyPageSecurityHeaders, createKeyedRateLimiter, enforcePublicRateLimit, publicClientKey,
} from '../lib/security.js';

const hash = body => `'sha256-${crypto.createHash('sha256').update(body).digest('base64')}'`;

// Todo bloco inline estático das páginas precisa estar na CSP por hash;
// editar o bloco sem atualizar lib/security.js quebra este teste (e
// quebraria a página em produção se passasse).
test('hashes CSP cobrem todos os blocos inline das páginas', () => {
  const pages = fs.readdirSync(new URL('../pages/', import.meta.url)).filter(n => n.endsWith('.js'));
  for (const name of pages) {
    const source = fs.readFileSync(new URL(`../pages/${name}`, import.meta.url), 'utf8');
    for (const m of source.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      assert.ok(INLINE_SCRIPT_HASHES.includes(hash(m[1])), `${name}: script inline sem hash na CSP (${hash(m[1])})`);
    }
    for (const m of source.matchAll(/<style>([\s\S]*?)<\/style>/g)) {
      assert.ok(INLINE_STYLE_HASHES.includes(hash(m[1])), `${name}: style inline sem hash na CSP (${hash(m[1])})`);
    }
    assert.doesNotMatch(source, /\son(click|change|input|submit|load)=/, `${name}: handler inline bloqueado pela CSP`);
  }
});

test('CSP de página é estrita em script e mede style-src-attr em report-only', () => {
  const headers = {};
  applyPageSecurityHeaders({ setHeader: (k, v) => { headers[k] = v; } });
  assert.equal(headers['Content-Security-Policy'], PAGE_CONTENT_SECURITY_POLICY);
  assert.doesNotMatch(headers['Content-Security-Policy'], /script-src[^;]*unsafe-inline/);
  assert.match(headers['Content-Security-Policy'], /script-src-attr 'none'/);
  assert.match(headers['Content-Security-Policy-Report-Only'], /style-src-attr 'none'/);
  assert.equal(headers['X-Permitted-Cross-Domain-Policies'], 'none');
});

test('share-import não tem script/style inline', () => {
  const html = fs.readFileSync(new URL('../public/share-import.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/);
  assert.doesNotMatch(html, /<style/);
  assert.ok(html.includes('href="/share-import.css"'));
});

test('rate limit público bloqueia excesso por IP com 429 e Retry-After', () => {
  const limiter = createKeyedRateLimiter({ windowMs: 60_000, max: 2 });
  const req = { headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' } };
  assert.equal(publicClientKey(req), '203.0.113.9');
  const makeRes = () => ({ headers: {}, setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
  assert.equal(enforcePublicRateLimit(limiter, req, makeRes()), true);
  assert.equal(enforcePublicRateLimit(limiter, req, makeRes()), true);
  const blocked = makeRes();
  assert.equal(enforcePublicRateLimit(limiter, req, blocked), false);
  assert.equal(blocked.code, 429);
  assert.ok(blocked.headers['Retry-After']);
});
