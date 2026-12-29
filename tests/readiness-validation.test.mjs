import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  isValidTelegramWebhookSecret,
  isValidIncidentEmail,
  incidentContactState
} from '../lib/readiness-validation-core.js';

// Frente 2 do portal 100% (2026-12-29): fecha as divergências J10
// nomeadas em BLOQUEADORES-J2-J6-J10-2026-12-27.md. Valores sintéticos;
// nenhum segredo ou e-mail real neste arquivo.

test('segredo do webhook: mesmo critério 32–256 restrito nos três pontos', () => {
  assert.equal(isValidTelegramWebhookSecret('a'.repeat(32)), true);
  assert.equal(isValidTelegramWebhookSecret('A9_-'.repeat(64)), true); // 256
  assert.equal(isValidTelegramWebhookSecret('a'.repeat(31)), false);
  assert.equal(isValidTelegramWebhookSecret('a'.repeat(257)), false);
  // Antes o recebimento aceitava >= 32 de qualquer alfabeto:
  assert.equal(isValidTelegramWebhookSecret('!'.repeat(40)), false);
  assert.equal(isValidTelegramWebhookSecret('a'.repeat(20) + ' ' + 'b'.repeat(20)), false);
  assert.equal(isValidTelegramWebhookSecret(''), false);
  assert.equal(isValidTelegramWebhookSecret(null), false);
  assert.equal(isValidTelegramWebhookSecret(undefined), false);
});

test('contato de incidentes: presença não basta, formato do cadastro', () => {
  assert.equal(isValidIncidentEmail('contato@exemplo.com.br'), true);
  assert.equal(isValidIncidentEmail('sem-arroba'), false);
  assert.equal(isValidIncidentEmail('a@b'), false);
  assert.equal(isValidIncidentEmail('a b@c.d'), false);
  assert.deepEqual(incidentContactState('contato@exemplo.com'), { ready: true, state: 'READY' });
  assert.deepEqual(incidentContactState(''), { ready: false, state: 'MISSING' });
  assert.deepEqual(incidentContactState(null), { ready: false, state: 'MISSING' });
  assert.deepEqual(incidentContactState('legado-invalido'), { ready: false, state: 'INVALID_FORMAT' });
});

test('fiação: readiness e recebimento usam o núcleo, sem critério duplicado', async () => {
  const readiness = await fs.readFile(new URL('../api/readiness.js', import.meta.url), 'utf8');
  const incoming = await fs.readFile(new URL('../api/telegram/incoming.js', import.meta.url), 'utf8');
  assert.match(readiness, /isValidTelegramWebhookSecret\(telegramWebhookSecret\)/);
  assert.match(readiness, /incidentContactState\(q\[9\]\.rows\[0\]\?\.email\)/);
  assert.doesNotMatch(readiness, /Boolean\(q\[9\]\.rows\[0\]\?\.email\)/);
  assert.match(incoming, /!isValidTelegramWebhookSecret\(secret\)/);
  assert.doesNotMatch(incoming, /secret\.length<32/);
});
