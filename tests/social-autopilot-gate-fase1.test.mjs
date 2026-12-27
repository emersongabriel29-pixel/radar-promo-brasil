import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../lib/social-autopilot.js', import.meta.url), 'utf8');
test('social autopilot só seleciona oferta aprovada (automática ou override)', () => {
  assert.match(src, /o\.status IN \('APPROVED','PUBLISHED'\)/);
  assert.doesNotMatch(src, /o\.status IN \('APPROVED','READY'\)/);
});
test('claim social exige aprovação + preço oficial OFFICIAL_API ≤24h', () => {
  assert.match(src, /offer_price_history ph/);
  assert.match(src, /ph\.source_type='OFFICIAL_API'/);
  assert.match(src, /ph\.verified_at>=now\(\)-interval '24 hours' AND ph\.verified_at<=now\(\)/);
});

test('social sem gate comercial/humano: min_score e require_approval legados ignorados', () => {
  assert.doesNotMatch(src, /require_approval:true/);
  assert.doesNotMatch(src, /min_score:70/);
  assert.doesNotMatch(src, /s\.require_approval\?'DRAFT'/);
});
