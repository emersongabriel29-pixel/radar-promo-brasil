import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPACTACAO_CONFIRMACAO,
  COMPACTACAO_EXPECTED_ROWS,
  COMPACTACAO_STEPS,
  checkApplyGates,
  validateApplyRequest
} from '../lib/compactacao-apply-core.js';

// Compactação autorizada por Emerson em 2026-12-29 19:14. O teste
// prova a allowlist fechada e os portões; a execução viva é medida
// pela rota (Passo 0 antes/depois), não por este teste.
function preview(overrides = {}) {
  return {
    provider: 'SUPABASE',
    measuredAt: '2026-12-29T22:15:11.472Z',
    verdict: 'PASSA',
    databaseSize: { proven: true, bytes: 401716915 },
    relations: { tables: 68, sumBytes: 385892352 },
    targetTables: Object.entries(COMPACTACAO_EXPECTED_ROWS).map(([table, exactRows]) => ({
      table,
      exactRows,
      totalBytes: table === 'affiliate_discovery_snapshots' ? 40034304 : 1000
    })),
    foreignKeysToSnapshots: { proven: true, count: 0, constraints: [] },
    ...overrides
  };
}

test('allowlist fechada: 4 passos, sem CASCADE, sem price_history', () => {
  assert.deepEqual(Object.keys(COMPACTACAO_STEPS).sort(), [
    'items-vacuum-full',
    'offers-vacuum-full',
    'publications-vacuum-full',
    'snapshots-truncate'
  ]);
  for (const step of Object.values(COMPACTACAO_STEPS)) {
    assert.ok(!/CASCADE/i.test(step.sql), step.sql);
    assert.ok(!step.sql.includes('offer_price_history'), step.sql);
    assert.ok(!step.sql.includes(';'), step.sql);
  }
  assert.equal(
    COMPACTACAO_STEPS['snapshots-truncate'].sql,
    'TRUNCATE TABLE "affiliate_discovery_snapshots"'
  );
});

test('validação: flag desligada, passo fora da allowlist e confirmação errada param', () => {
  const body = { step: 'snapshots-truncate', confirmacao: COMPACTACAO_CONFIRMACAO };
  assert.equal(validateApplyRequest(body, false).error, 'COMPACTACAO_APPLY_DISABLED');
  assert.equal(
    validateApplyRequest({ step: 'drop-tudo', confirmacao: COMPACTACAO_CONFIRMACAO }, true).error,
    'COMPACTACAO_STEP_NOT_ALLOWED'
  );
  assert.equal(
    validateApplyRequest({ step: 'snapshots-truncate', confirmacao: 'sim' }, true).error,
    'COMPACTACAO_CONFIRMACAO_INVALID'
  );
  assert.equal(validateApplyRequest(body, true).ok, true);
});

test('portões: inventário exato passa; contagem divergente ou FK não provada param', () => {
  assert.equal(checkApplyGates(preview(), 'snapshots-truncate').ok, true);
  const divergente = preview();
  divergente.targetTables = divergente.targetTables.map((entry) =>
    entry.table === 'affiliate_discovery_snapshots' ? { ...entry, exactRows: 1 } : entry
  );
  const gates = checkApplyGates(divergente, 'snapshots-truncate');
  assert.equal(gates.ok, false);
  assert.ok(gates.failures.includes('ROWS_DIVERGE:affiliate_discovery_snapshots'));
  const fkNaoProvada = preview({
    foreignKeysToSnapshots: { proven: false, count: null, constraints: null }
  });
  assert.ok(
    checkApplyGates(fkNaoProvada, 'snapshots-truncate').failures.includes(
      'FOREIGN_KEYS_NOT_PROVEN_ZERO'
    )
  );
  // VACUUM não exige FK, mas exige contagens e provedor.
  assert.equal(checkApplyGates(fkNaoProvada, 'items-vacuum-full').ok, true);
  assert.ok(
    checkApplyGates(preview({ provider: 'HATCHABLE' }), 'items-vacuum-full').failures.includes(
      'PROVIDER_NOT_SUPABASE'
    )
  );
});
