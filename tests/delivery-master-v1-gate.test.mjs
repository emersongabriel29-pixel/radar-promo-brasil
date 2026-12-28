import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { eligiblePublication, claimStatements } from '../lib/delivery.js';

// Modelo automático (Emerson, 2026-12-26): master_v1 não contorna a
// aprovação (automática por ranking dentro do freio, ou override humano)
// nem o preço oficial ≤24h. Contrato SQL de todos os claims.
const autopilot = readFileSync(new URL('../lib/autopilot.js', import.meta.url), 'utf8');
const telegramJob = readFileSync(new URL('../api/jobs/telegram.js', import.meta.url), 'utf8');

test('master_v1 + oferta não aprovada (PENDING/NEEDS_REVIEW/READY) não é elegível', () => {
  assert.doesNotMatch(eligiblePublication, /'PENDING'|'NEEDS_REVIEW'/);
  // Nenhum ramo aceita status de oferta fora de APPROVED/PUBLISHED.
  const statusLists = [...eligiblePublication.matchAll(/_offer\.status IN \(([^)]*)\)/g)].map(m => m[1]);
  assert.ok(statusLists.length >= 3);
  for (const list of statusLists) assert.equal(list, "'APPROVED','PUBLISHED'");
});

test('master_v1 + aprovada sem preço oficial ≤24h não é elegível (sem isenção master_v1)', () => {
  assert.doesNotMatch(eligiblePublication, /eligibility_policy_version='master_v1' OR/);
  assert.match(eligiblePublication, /p\.offer_id IS NULL OR EXISTS\(SELECT 1 FROM offer_price_history ph/);
  assert.match(eligiblePublication, /ph\.source_type IN \('OFFICIAL_API','MANUAL_AFFILIATE_PAGE'\)/);
  assert.match(eligiblePublication, /ph\.source_type='OFFICIAL_API' AND ph\.verified_at>=now\(\)-interval '24 hours'/);
  assert.match(eligiblePublication, /ph\.source_type='MANUAL_AFFILIATE_PAGE' AND ph\.verified_at>=now\(\)-interval '48 hours'/);
  // Snapshot diário nunca satisfaz: só OFFICIAL_API entra no gate.
  assert.doesNotMatch(eligiblePublication, /DAILY_SNAPSHOT/);
});

test('master_v1 + aprovada + preço oficial recente é elegível (imagem/classificação opcionais)', () => {
  const masterBranch = eligiblePublication.match(/\(p\.eligibility_policy_version='master_v1'[\s\S]*?\)\s*OR/)[0];
  assert.match(masterBranch, /verified_offer\.status IN \('APPROVED','PUBLISHED'\)/);
  assert.match(masterBranch, /NULLIF\(trim\(verified_offer\.title\),''\) IS NOT NULL/);
  assert.match(masterBranch, /verified_offer\.current_price>0/);
  assert.match(masterBranch, /verified_offer\.affiliate_url/);
  assert.doesNotMatch(masterBranch, /image_url|image_storage_key|classification_status/);
});

test('legacy mantém o comportamento (validação, classificação e imagem exigidas)', () => {
  const legacyBranch = eligiblePublication.match(/\(COALESCE\(p\.eligibility_policy_version,'legacy'\)<>'master_v1'[\s\S]*?\)\)\)\)/)[0];
  assert.match(legacyBranch, /verified_offer\.status IN \('APPROVED','PUBLISHED'\)/);
  assert.match(legacyBranch, /validation_status IN \('VALIDATED','APPROVED'\)/);
  assert.match(legacyBranch, /classification_status,''\) <> 'REVIEW'/);
  assert.match(legacyBranch, /image_storage_key/);
  assert.match(legacyBranch, /image_url/);
});

test('claim (Telegram e WhatsApp) herda os gates de aprovação e preço oficial', () => {
  for (const sql of [claimStatements('pub', 'acc')[1].sql, claimStatements('pub', 'acc', null, '$5')[1].sql]) {
    assert.doesNotMatch(sql, /'PENDING'|'NEEDS_REVIEW'/);
    assert.match(sql, /source_type IN \('OFFICIAL_API','MANUAL_AFFILIATE_PAGE'\)/);
    assert.match(sql, /interval '24 hours'/);
  }
});

test('autopilot aprova automaticamente quem cabe no freio, sem marcar READY', () => {
  assert.doesNotMatch(autopilot, /UPDATE offers SET status='READY'/);
  assert.match(autopilot, /eligibility_policy_version:'master_v1'/);
  assert.match(autopilot, /AUTO_APPROVED_RANKING_V1|AUTO_APPROVAL_MARKER/);
  assert.match(autopilot, /publicationPrioritySql/);
});

test('job do Telegram só promove legacy→master_v1 de oferta aprovada e não altera o status dela', () => {
  assert.doesNotMatch(telegramJob, /UPDATE offers o\s+SET status='READY'/);
  assert.match(telegramJob, /AND o\.status IN \('APPROVED','PUBLISHED'\)/);
  assert.doesNotMatch(telegramJob, /o\.status IN \('PENDING'/);
});
