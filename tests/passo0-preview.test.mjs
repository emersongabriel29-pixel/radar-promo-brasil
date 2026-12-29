import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { buildPasso0Preview, PASSO0_EXPECTED } from '../lib/passo0-preview-core.js';

// Inventário real de 2026-12-29 (v738/476f50f, banco vivo Supabase):
// 68 tabelas, soma das relações 385.892.352 bytes, contagens exatas
// abaixo. As 63 tabelas restantes somam 8.093.696 bytes derivados
// (385.892.352 - 377.798.656 das 5 alvo); aqui entram como uma linha
// sintética só para fechar a soma — o teste prova o cálculo e o
// veredito, não substitui a medição viva da rota.
const TARGET_RELATIONS = [
  { table: 'affiliate_discovery_items', totalBytes: 262119424 },
  { table: 'affiliate_discovery_snapshots', totalBytes: 40034304 },
  { table: 'offers', totalBytes: 34103296 },
  { table: 'publications', totalBytes: 31637504 },
  { table: 'offer_price_history', totalBytes: 9904128 }
];
const RELATIONS_68 = [
  ...TARGET_RELATIONS,
  ...Array.from({ length: 62 }, (_, i) => ({ table: `outra_${i}`, totalBytes: 0 })),
  { table: 'outras_63_soma', totalBytes: 8093696 }
];
const EXACT = { ...PASSO0_EXPECTED.exactRows };

function measurement(overrides = {}) {
  return {
    provider: 'SUPABASE',
    measuredAt: '2026-12-29T22:05:21.164Z',
    relations: RELATIONS_68,
    exactCounts: EXACT,
    databaseSize: { proven: true, bytes: 400000000, method: 'pg_database_size(current_database())', limitation: null },
    foreignKeysToSnapshots: { proven: true, count: 0, constraints: [], method: 'pg_constraint', limitation: null },
    ...overrides
  };
}

test('passo0 passa com inventário exato, FKs 0 provadas e tamanho medido', () => {
  const preview = buildPasso0Preview(measurement());
  assert.equal(preview.mode, 'PASSO0_PREVIEW_READ_ONLY');
  assert.equal(preview.applyAvailable, false);
  assert.equal(preview.verdict, 'PASSA');
  assert.equal(preview.relations.tables, 68);
  assert.equal(preview.relations.sumBytes, 385892352);
  assert.equal(preview.relations.divergenceBytes, 0);
  assert.equal(preview.databaseSize.bytes, 400000000);
  assert.equal(preview.foreignKeysToSnapshots.count, 0);
  assert.deepEqual(preview.targetTables.map((t) => t.exactRows), [4967, 0, 11689, 16640, 14236]);
  assert.ok(preview.criteria.every((c) => c.status === 'PASSA'));
});

test('FK/tamanho não provados nunca viram 0: veredito misto nomeado', () => {
  const preview = buildPasso0Preview(measurement({
    databaseSize: { proven: false, bytes: null, method: null, limitation: 'ponte bloqueou' },
    foreignKeysToSnapshots: { proven: false, count: null, constraints: null, method: null, limitation: 'ponte bloqueou catálogo' }
  }));
  assert.equal(preview.verdict, 'PASSA_NO_PROVADO_PARA_NO_NAO_PROVADO');
  assert.equal(preview.foreignKeysToSnapshots.count, null);
  assert.equal(preview.databaseSize.bytes, null);
  assert.deepEqual(preview.verdictDetail.unproven.sort(), ['database_size_measured', 'foreign_keys_to_snapshots_zero']);
  assert.ok(preview.limitations.some((l) => l.includes('NÃO provadas')));
});

test('divergência dura para: snapshots com linhas ou FK existente', () => {
  const withRows = buildPasso0Preview(measurement({
    exactCounts: { ...EXACT, affiliate_discovery_snapshots: 3 }
  }));
  assert.equal(withRows.verdict, 'PARA');
  assert.ok(withRows.verdictDetail.failed.includes('snapshots_zero_rows'));
  const withFk = buildPasso0Preview(measurement({
    foreignKeysToSnapshots: {
      proven: true, count: 1, method: 'pg_constraint', limitation: null,
      constraints: [{ constraint: 'fk_x', sourceTable: 'offers', targetTable: 'affiliate_discovery_snapshots' }]
    }
  }));
  assert.equal(withFk.verdict, 'PARA');
  assert.ok(withFk.verdictDetail.failed.includes('foreign_keys_to_snapshots_zero'));
});

test('soma fora da tolerância para e nomeia a divergência em bytes', () => {
  const preview = buildPasso0Preview(measurement({
    relations: RELATIONS_68.map((r) => r.table === 'outras_63_soma' ? { ...r, totalBytes: r.totalBytes + 2000000 } : r)
  }));
  assert.equal(preview.verdict, 'PARA');
  assert.equal(preview.relations.divergenceBytes, 2000000);
});

test('rota e lib são somente leitura: sem DDL/TRUNCATE/VACUUM/apply', async () => {
  const route = await fs.readFile(new URL('../api/admin/passo0-preview.js', import.meta.url), 'utf8');
  const lib = await fs.readFile(new URL('../lib/passo0-preview.js', import.meta.url), 'utf8');
  assert.match(route, /export const access = 'admin'/);
  assert.match(route, /export const methods = \['GET'\]/);
  const codeOnly = (src) => src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  for (const source of [codeOnly(route), codeOnly(lib)]) {
    assert.doesNotMatch(source, /\b(TRUNCATE|VACUUM|DROP|ALTER|CREATE TABLE|DELETE FROM|UPDATE\s+\w+\s+SET|INSERT INTO)\b/);
  }
});
