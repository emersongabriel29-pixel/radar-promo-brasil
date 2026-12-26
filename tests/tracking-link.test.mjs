import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trackingUrl, applyTrackingToMessage, deterministicSubId, shopeeSubIds } from '../lib/tracking-link.js';

const PUB = '123e4567-e89b-12d3-a456-426614174000';
const AFFILIATE = 'https://shope.ee/exemplo-afiliado';

test('simulado ponta a ponta: mensagem do canal leva tracking, não o afiliado direto', () => {
  const tracked = trackingUrl('https://radar-promo-brasil.hatchable.site', PUB);
  assert.equal(tracked, 'https://radar-promo-brasil.hatchable.site/api/r/' + PUB);
  const message = applyTrackingToMessage('Oferta!\nCompre: ' + AFFILIATE, AFFILIATE, tracked);
  assert.ok(message.includes(tracked));
  assert.ok(!message.includes(AFFILIATE));
  // /api/r/ antigo de outra publicação é substituído pelo desta
  const old = applyTrackingToMessage('Link https://x.example/api/r/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', AFFILIATE, tracked);
  assert.ok(old.includes(tracked) && !old.includes('aaaaaaaa'));
  // sem tracking válido, mensagem original é preservada
  assert.equal(trackingUrl('http://inseguro.example', PUB), '');
  assert.equal(applyTrackingToMessage('oi ' + AFFILIATE, AFFILIATE, ''), 'oi ' + AFFILIATE);
});

test('SubID determinístico por grupo+oferta, alfanumérico (Shopee/u1)', () => {
  const a = deterministicSubId({ group: 'Tech & Eletrônicos', offer: 'Fone X9' });
  assert.equal(a, deterministicSubId({ group: 'Tech & Eletrônicos', offer: 'Fone X9' }));
  assert.match(a, /^[a-zA-Z0-9]+$/);
  assert.notEqual(a, deterministicSubId({ group: 'Casa & Lar', offer: 'Fone X9' }));
  const subs = shopeeSubIds({ group: 'Tech', category: 'Eletrônicos', offer: 'Fone X9' });
  assert.equal(subs[0], 'RADAR');
  assert.ok(subs.length <= 5 && subs.every(s => /^[a-zA-Z0-9]+$/.test(s)));
});

test('canais não substituem mais tracking pelo afiliado direto (contrato)', () => {
  for (const file of ['api/jobs/telegram.js', 'api/jobs/whatsapp-channel.js', 'api/n8n/bridge.js']) {
    const src = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    assert.ok(src.includes('applyTrackingToMessage'), file);
    assert.ok(!/replace\(\/https\?:.*api\\\/r\/.*affiliate/.test(src), file);
  }
  const bridge = readFileSync(new URL('../api/n8n/bridge.js', import.meta.url), 'utf8');
  assert.ok(!bridge.includes('trackingUrl=String(item.affiliateUrl'), 'bridge tracking não é no-op');
});
