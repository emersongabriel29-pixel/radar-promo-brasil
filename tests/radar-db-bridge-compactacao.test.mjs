import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Liberacao de DDL na ponte autorizada por Emerson em 2026-12-29
// 19:23 (decisao separada "2", somente a compactacao aprovada, com
// travas). O teste extrai validateStatement da Edge Function
// versionada e prova a allowlist fechada/exata sem redeploy nem banco.
const source = readFileSync(
  new URL('../supabase/functions/radar-db-bridge/index.ts', import.meta.url),
  'utf8'
);
const start = source.indexOf('const COMPACTACAO_DDL_ALLOWLIST');
const end = source.indexOf('function getClient()');
assert.ok(start >= 0 && end > start, 'trecho da allowlist nao encontrado');
const sandbox = { TextEncoder, MAX_SQL_BYTES: 64_000 };
vm.createContext(sandbox);
vm.runInContext(
  `const encoder = new TextEncoder();\n${source.slice(start, end)}\nthis.validateStatement = validateStatement;`,
  sandbox
);
const { validateStatement } = sandbox;

const ALLOWED = [
  'TRUNCATE TABLE "affiliate_discovery_snapshots"',
  'VACUUM (FULL, ANALYZE) "affiliate_discovery_items"',
  'VACUUM (FULL, ANALYZE) "publications"',
  'VACUUM (FULL, ANALYZE) "offers"'
];

test('allowlist exata: os 4 comandos da compactacao passam fora de transacao', () => {
  for (const sql of ALLOWED) {
    assert.equal(validateStatement(sql, [], true).query, sql);
    assert.ok(!/CASCADE/i.test(sql), sql);
    assert.ok(!sql.includes('offer_price_history'), sql);
  }
});

test('DDL da compactacao nao passa em transacao nem com parametros', () => {
  for (const sql of ALLOWED) {
    assert.throws(() => validateStatement(sql, [], false), /SQL_OPERATION_NOT_ALLOWED/);
    assert.throws(() => validateStatement(sql, [1], true), /INVALID_PARAMETERS/);
  }
});

test('variantes e DDL generico seguem recusados', () => {
  const refused = [
    'TRUNCATE TABLE "affiliate_discovery_snapshots" CASCADE',
    'TRUNCATE TABLE "offers"',
    'truncate table "affiliate_discovery_snapshots"',
    'VACUUM (FULL, ANALYZE) "offer_price_history"',
    'VACUUM "offers"',
    'DROP TABLE "offers"',
    'ALTER TABLE "offers" ADD COLUMN x int',
    'CREATE TABLE x (id int)',
    '-- comentario\nTRUNCATE TABLE "affiliate_discovery_snapshots"',
    'TRUNCATE TABLE "affiliate_discovery_snapshots"; SELECT 1'
  ];
  for (const sql of refused) {
    assert.throws(
      () => validateStatement(sql, [], true),
      /SQL_OPERATION_NOT_ALLOWED|MULTIPLE_STATEMENTS_NOT_ALLOWED/,
      sql
    );
  }
});

test('verbos normais da ponte seguem como antes', () => {
  assert.equal(validateStatement('SELECT 1', [], true).query, 'SELECT 1');
  assert.equal(
    validateStatement('UPDATE offers SET x = $1', [1], false).query,
    'UPDATE offers SET x = $1'
  );
});
