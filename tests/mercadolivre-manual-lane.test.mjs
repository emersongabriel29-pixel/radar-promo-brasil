import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeManualLaneBatch, isMeliLaUrl } from '../lib/mercadolivre-manual-lane.js';
import { trustedPriceExistsSql, MANUAL_AFFILIATE_PRICE_SOURCE } from '../lib/trusted-price.js';
import { isOfferExpired48h, notExpired48hSql, planDispatchRecheck } from '../lib/offer-expiry-core.js';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('lane manual ML aceita só meli.la com confirmação e preço manual', () => {
  assert.equal(isMeliLaUrl('https://meli.la/2Fbr3Ea'), 'https://meli.la/2Fbr3Ea');
  assert.equal(isMeliLaUrl('https://www.mercadolivre.com.br/produto'), '');
  const batch = normalizeManualLaneBatch({
    confirmedManualPrice: true,
    items: [
      { affiliateUrl: 'https://meli.la/abc', title: 'Power Bank', currentPrice: '96,77', originalPrice: '199,00' },
      { affiliateUrl: 'https://meli.la/abc', title: 'Duplicado', currentPrice: 10 },
      { affiliateUrl: 'https://example.com/x', title: 'Errado', currentPrice: 10 },
    ],
  });
  assert.equal(batch.ok, true);
  assert.equal(batch.items.length, 1);
  assert.equal(batch.items[0].currentPrice, 9677);
  assert.equal(batch.rejected.length, 2);
  assert.equal(normalizeManualLaneBatch({ items: batch.items }).ok, false);
});

test('preço manual vale 48h, não vira OFFICIAL_API e expira sem revalidação', () => {
  assert.equal(MANUAL_AFFILIATE_PRICE_SOURCE, 'MANUAL_AFFILIATE_PAGE');
  assert.match(trustedPriceExistsSql({ offerAlias: 'o' }), /MANUAL_AFFILIATE_PAGE/);
  assert.match(trustedPriceExistsSql({ offerAlias: 'o' }), /interval '48 hours'/);
  assert.match(notExpired48hSql('o'), /MANUAL_AFFILIATE_PAGE/);
  const now = new Date('2026-12-30T12:00:00Z');
  assert.equal(isOfferExpired48h({ status: 'APPROVED', lastOfficialVerifiedAt: '2026-12-28T12:00:00Z', createdAt: '2026-12-28T12:00:00Z' }, now), true);
  const plan = planDispatchRecheck({
    offerId: 'o1', offerStatus: 'APPROVED', offerCreatedAt: '2026-12-28T13:00:00Z',
    lastOfficialVerifiedAt: '2026-12-28T13:00:00Z', latestOfficialVerifiedAt: '2026-12-28T13:00:00Z',
    latestOfficialPriceMatches: true, priceSourceType: 'MANUAL_AFFILIATE_PAGE',
  }, {}, new Date('2026-12-30T12:00:00Z'));
  assert.equal(plan.action, 'send');
});

test('importação não publica e caminhos principais usam preço confiável', () => {
  const api = read('api/mercadolivre/manual-lane.js');
  assert.match(api, /MANUAL_AFFILIATE_PRICE_SOURCE/);
  assert.match(api, /queued: false, published: false/);
  assert.doesNotMatch(api, /INSERT INTO publications/);
  for (const path of ['lib/autopilot.js', 'lib/delivery.js', 'api/data.js', 'api/batches.js', 'lib/public-offers-feed.js']) {
    assert.match(read(path), /trustedPriceExistsSql/, path);
  }
  assert.match(read('public/radar.js'), /Lane manual Mercado Livre \(meli\.la\)/);
  assert.match(read('public/radar.js'), /importMercadoLivreManualLane/);
});
