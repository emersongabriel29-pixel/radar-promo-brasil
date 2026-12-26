import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../lib/social-autopilot.js', import.meta.url), 'utf8');
test('social autopilot só seleciona oferta aprovada por humano (Fase 1)', () => {
  assert.match(src, /o\.status IN \('APPROVED','PUBLISHED'\)/);
  assert.doesNotMatch(src, /o\.status IN \('APPROVED','READY'\)/);
});
test('claim social exige aprovação + preço oficial OFFICIAL_API ≤24h (Fase 1)', () => {
  assert.match(src, /offer_price_history ph/);
  assert.match(src, /ph\.source_type='OFFICIAL_API'/);
  assert.match(src, /ph\.verified_at>now\(\)-interval '24 hours'/);
});
