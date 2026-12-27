import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deliveryBackoffSeconds } from '../lib/delivery-retry.js';
import { isOfferExpired48h } from '../lib/offer-expiry-core.js';
import { isGroupConnectionUsable } from '../lib/whatsapp-destination-core.js';
import { buildPublicFeedQueries, parsePublicFeedQuery } from '../lib/public-offers-feed.js';

const read = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

test('J6 fronteira 48h00 expira igual ao SQL', () => {
  const now = new Date('2026-12-27T12:00:00Z');
  const ref = new Date(now.getTime() - 48 * 3600e3).toISOString();
  assert.equal(isOfferExpired48h({ status: 'APPROVED', lastOfficialVerifiedAt: ref }, now), true);
});

test('J3 retry_after tem teto de 6h', () => {
  assert.equal(deliveryBackoffSeconds(0, 2147483647), 21600);
  assert.equal(deliveryBackoffSeconds(0, 3600), 3600);
});

test('J5 diagnóstico WhatsApp no futuro não é utilizável', () => {
  const now = new Date('2026-12-27T12:00:00Z');
  const conn = { status: 'ACTIVE', external_id: 'x', group_messaging_supported: true, verified_groups: ['g'], last_verified_at: new Date(now.getTime() + 3600e3).toISOString() };
  assert.equal(isGroupConnectionUsable(conn, 'g', now), false);
});

test('J4 feed exige https e preço positivo, original nulo consistente', () => {
  const sql = buildPublicFeedQueries(parsePublicFeedQuery({})).rowsSql;
  assert.match(sql, /current_price>0/);
  assert.match(sql, /affiliate_url LIKE 'https:\/\/%'/);
  assert.match(sql, /original_price IS NOT DISTINCT FROM/);
});

test('J7 exceções pedem confirmação e manual é guardado', () => {
  const panel = read('public/radar.js');
  for (const fn of ['askRadarAssistant', 'reviewOfferImage', 'runAiCurator', 'captureMonitor']) {
    const start = panel.indexOf('async function ' + fn);
    assert.ok(start >= 0 && panel.slice(start, start + 220).includes('confirmAction'), fn);
  }
  const data = read('api/data.js');
  assert.match(data, /manual:'\+offerId/);
  assert.match(data, /Grupo WhatsApp sem conexão verificada/);
  assert.match(read('api/batches.js'), /const candidates=group\.offers/);
  assert.match(read('lib/autopilot.js'), /APPROVED órfã/);
});
