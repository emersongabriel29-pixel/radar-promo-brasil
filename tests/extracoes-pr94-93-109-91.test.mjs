import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { classifyAliExpressError } from '../lib/aliexpress-error.js';
import {
  publicationPriority, publicationPriorityDetail, publicationPrioritySql,
} from '../lib/publication-priority.js';

// Extrações confirmadas pelo Pikachu em 2026-12-28, refeitas sobre a main:
// 1) erro AliExpress não sensível (#94/#93); 2) dependabot + anti-envelope
// JSON em arquivo-fonte (#109); 3) desconto não verificado não pontua (#91).

test('erro AliExpress: log só tem kind, providerCode e requestId', () => {
  const classified = classifyAliExpressError({
    status: 502, providerCode: 'InsufficientPermission', requestId: 'req-123',
    message: 'segredo-na-mensagem', appSecret: 'nao-pode-vazar', sign: 'assinatura',
  });
  assert.deepEqual(classified, {
    kind: 'PROVIDER_ERROR', providerCode: 'InsufficientPermission', requestId: 'req-123',
  });
  const serialized = JSON.stringify(classified);
  assert.doesNotMatch(serialized, /segredo|nao-pode-vazar|assinatura/);
});

test('erro AliExpress: código com texto livre é descartado, kind por status', () => {
  assert.deepEqual(
    classifyAliExpressError({ status: 412, providerCode: 'mensagem com espaços e segredo' }),
    { kind: 'CONFIGURATION', providerCode: null, requestId: null },
  );
  assert.equal(classifyAliExpressError({ status: 502 }).kind, 'GATEWAY_ERROR');
  assert.equal(classifyAliExpressError({ name: 'TimeoutError' }).kind, 'TIMEOUT');
});

test('dependabot existe com limite de PRs abertas', () => {
  const yml = readFileSync(new URL('../.github/dependabot.yml', import.meta.url), 'utf8');
  assert.match(yml, /package-ecosystem: npm/);
  assert.match(yml, /open-pull-requests-limit: 5/);
  assert.match(yml, /package-ecosystem: github-actions/);
  assert.match(yml, /open-pull-requests-limit: 3/);
});

// Envelope JSON em arquivo-fonte: arquivo .js/.mjs cujo conteúdo é um objeto
// JSON (ex.: {"path": "...", "content": "..."}) em vez de código. Já mordeu
// o projeto em api/telegram/incoming.js; a fronteira barra a regressão.
export function isJsonEnvelopeSource(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed.startsWith('{')) return false;
  try {
    const parsed = JSON.parse(trimmed);
    return Boolean(parsed) && typeof parsed === 'object' && !Array.isArray(parsed)
      && ('content' in parsed || 'path' in parsed || 'code' in parsed);
  } catch {
    return false;
  }
}

test('anti-envelope: envelope plantado é detectado', () => {
  const planted = JSON.stringify({ path: 'api/x.js', content: 'export const x = 1;' });
  assert.equal(isJsonEnvelopeSource(planted), true);
  assert.equal(isJsonEnvelopeSource('export const x = { a: 1 };\n'), false);
});

test('anti-envelope: nenhum arquivo-fonte da main é envelope JSON', () => {
  const roots = ['api', 'lib', 'public', 'scripts', 'tests'];
  const offenders = [];
  const walk = dir => {
    let entries;
    try { entries = readdirSync(new URL('../' + dir + '/', import.meta.url)); }
    catch { return; }
    for (const name of entries) {
      const rel = dir + '/' + name;
      const stat = statSync(new URL('../' + rel, import.meta.url));
      if (stat.isDirectory()) { if (name !== 'documentation' && name !== 'node_modules') walk(rel); }
      else if (/\.(js|mjs)$/.test(name)) {
        const text = readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
        if (isJsonEnvelopeSource(text)) offenders.push(rel);
      }
    }
  };
  roots.forEach(walk);
  assert.deepEqual(offenders, []);
});

test('desconto não verificado não pontua no ranking atual', () => {
  const base = { radar_score: 60, title: 'Fone', current_price: 15000, price_history_count: 0 };
  const semDesconto = publicationPriority({ ...base, original_price: null, discount_percent: 0 });
  const naoVerificado = publicationPriority({
    ...base, original_price: 150000, discount_percent: 90, original_price_verified: false,
  });
  const verificado = publicationPriority({
    ...base, original_price: 150000, discount_percent: 90, original_price_verified: true,
  });
  assert.equal(naoVerificado.score, semDesconto.score);
  assert.equal(publicationPriorityDetail({
    ...base, original_price: 150000, original_price_verified: false,
  }).known.discount, false);
  assert.ok(verificado.score > naoVerificado.score);
  // SQL: sem expressão de verificação, comportamento atual; com ela, o
  // desconto só é conhecido quando verificado.
  assert.doesNotMatch(publicationPrioritySql('p', 'o', 'd'), /original_price_verified/);
  assert.match(
    publicationPrioritySql('p', 'o', 'd', 'o.original_price_verified'),
    /o\.original_price_verified/,
  );
});
