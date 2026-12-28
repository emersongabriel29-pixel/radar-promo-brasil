import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ACTIVE_OFFER_STATUSES,
  EXPIRY_MARKER,
  OFFER_EXPIRY_HOURS,
  isOfferExpired48h,
  offerExpiryReference,
} from '../lib/offer-expiry-core.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const now = new Date('2026-12-25T21:41:00-03:00');
const hoursAgo = h => new Date(now.getTime() - h * 3600 * 1000).toISOString();

// Regra das 48 horas (Emerson, 2026-12-25): oferta ativa sem revalidação
// de preço oficial (OFFICIAL_API) há mais de 48h sai do catálogo/fila por
// expiração reversível. Snapshot diário não renova o prazo.

test('prazo é 48h e cobre os status ativos do catálogo/fila', () => {
  assert.equal(OFFER_EXPIRY_HOURS, 48);
  for (const s of ['PENDING', 'READY', 'APPROVED']) assert.ok(ACTIVE_OFFER_STATUSES.includes(s));
});

test('APPROVED com preço oficial de 47h permanece; com 49h expira', () => {
  assert.equal(isOfferExpired48h({ status: 'APPROVED', lastOfficialVerifiedAt: hoursAgo(47), createdAt: hoursAgo(500) }, now), false);
  assert.equal(isOfferExpired48h({ status: 'APPROVED', lastOfficialVerifiedAt: hoursAgo(49), createdAt: hoursAgo(500) }, now), true);
});

test('nunca revalidada usa created_at (importação) como referência', () => {
  assert.equal(isOfferExpired48h({ status: 'PENDING', createdAt: hoursAgo(10) }, now), false);
  assert.equal(isOfferExpired48h({ status: 'READY', createdAt: hoursAgo(100) }, now), true);
  assert.equal(offerExpiryReference({ createdAt: hoursAgo(100) }).toISOString(), hoursAgo(100));
});

test('revalidação oficial recente renova mesmo oferta antiga', () => {
  assert.equal(isOfferExpired48h({ status: 'APPROVED', last_official_verified_at: hoursAgo(1), created_at: hoursAgo(1000) }, now), false);
});

test('status fora do catálogo ativo não expira de novo (idempotente)', () => {
  for (const s of ['ARCHIVED', 'REJECTED', 'DUPLICATE_MERGED', 'EXPIRED']) {
    assert.equal(isOfferExpired48h({ status: s, createdAt: hoursAgo(1000) }, now), false, s);
  }
});

test('job de expiração: só OFFICIAL_API conta, sem DELETE, com marcador e lote', () => {
  const lib = read('lib/offer-expiry.js');
  assert.match(lib, /source_type IN \('OFFICIAL_API','MANUAL_AFFILIATE_PAGE'\)/);
  assert.doesNotMatch(lib, /DAILY_SNAPSHOT/);
  assert.doesNotMatch(lib, /DELETE FROM offers/);
  assert.match(lib, /status = 'ARCHIVED'/);
  assert.match(lib, /LIMIT \$1/);
  assert.ok(lib.includes('EXPIRY_MARKER'));
  assert.equal(EXPIRY_MARKER, 'EXPIRADA_48H_SEM_PRECO_OFICIAL');
});

test('cron horário declarado e job é só de expiração (scheduler)', () => {
  const toml = read('hatchable.toml');
  assert.match(toml, /\[\[cron\]\]\npath = "\/api\/jobs\/offer-expiry-48h"\nschedule = "23 \* \* \* \*"/);
  const job = read('api/jobs/offer-expiry-48h.js');
  assert.match(job, /access = 'scheduler'/);
  assert.match(job, /expireStaleOffers/);
});

test('reativação de expirada exige preço oficial ≤48h + aprovação humana', () => {
  const data = read('api/data.js');
  assert.match(data, /ARCHIVED/);
  assert.match(data, /source_type IN \('OFFICIAL_API','MANUAL_AFFILIATE_PAGE'\) AND ph\.verified_at>now\(\)-interval '48 hours'/);
  assert.match(data, /regra das 48 horas/);
  const policy = read('lib/offer-flow-policy.js');
  assert.match(policy, /OFFER_EXPIRED_48H_WITHOUT_OFFICIAL_PRICE/);
});
