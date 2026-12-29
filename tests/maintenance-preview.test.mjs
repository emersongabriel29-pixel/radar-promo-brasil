import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  buildMaintenancePreview,
  estimateBloat,
  MAINTENANCE_TARGET_TABLES
} from '../lib/maintenance-preview-core.js';

// Inventário real de 2026-12-29 (readiness v734, banco vivo Supabase):
// 68 tabelas, 385.892.352 bytes; maiores tabelas abaixo. Linhas exatas do
// inventário herdado da frente. n_dead_tup aqui é sintético (o valor vivo
// só a rota mede); o teste prova o cálculo, não o número de produção.
const INVENTORY_ROWS = [
  { table_name: 'affiliate_discovery_items', total_bytes: 262119424, heap_bytes: 200000000, index_bytes: 60000000, live_rows_est: 4967, dead_rows_est: 95033 },
  { table_name: 'affiliate_discovery_snapshots', total_bytes: 40034304, heap_bytes: 30000000, index_bytes: 10034304, live_rows_est: 0, dead_rows_est: 0 },
  { table_name: 'offers', total_bytes: 34103296, heap_bytes: 25000000, index_bytes: 9000000, live_rows_est: 11689, dead_rows_est: 311 },
  { table_name: 'publications', total_bytes: 31637504, heap_bytes: 24000000, index_bytes: 7600000, live_rows_est: 16640, dead_rows_est: 360 },
  { table_name: 'offer_price_history', total_bytes: 9904128, heap_bytes: 8000000, index_bytes: 1904128, live_rows_est: 14236, dead_rows_est: 64 }
];
const EXACT = {
  affiliate_discovery_items: 4967,
  affiliate_discovery_snapshots: 0,
  offers: 11689,
  publications: 16640,
  offer_price_history: 14236
};

test('preview é somente leitura: sem apply, método nomeado, alvos com linhas exatas', () => {
  const preview = buildMaintenancePreview(INVENTORY_ROWS, EXACT, {
    provider: 'SUPABASE',
    storageLimitBytes: 500 * 1024 * 1024,
    measuredAt: '2026-12-29T18:53:46.916Z'
  });
  assert.equal(preview.mode, 'PREVIEW_READ_ONLY');
  assert.equal(preview.applyAvailable, false);
  assert.match(preview.method.deadSpace, /PG_STAT_DEAD_TUPLE_RATIO/);
  assert.deepEqual(preview.targetTables.map((t) => t.table), MAINTENANCE_TARGET_TABLES);
  assert.deepEqual(preview.targetTables.map((t) => t.exactRows), [4967, 0, 11689, 16640, 14236]);
  assert.deepEqual(preview.targetTables.map((t) => t.totalBytes),
    [262119424, 40034304, 34103296, 31637504, 9904128]);
  assert.equal(preview.totals.totalBytes, 377798656);
  assert.equal(preview.totals.exactTargetRows, 47532);
  assert.equal(preview.totals.storageLimitBytes, 524288000);
  assert.ok(preview.limitations.some((l) => l.includes('sem DDL, sem VACUUM/TRUNCATE')));
});

test('tabela vazia com bytes: faixa [heap, total] e candidata ALTA', () => {
  const preview = buildMaintenancePreview(INVENTORY_ROWS, EXACT, { provider: 'SUPABASE' });
  const snapshots = preview.targetTables[1];
  assert.equal(snapshots.estimateMethod, 'EMPTY_TABLE_BYTES');
  assert.equal(snapshots.deadRatio, 1);
  assert.deepEqual(snapshots.gainRangeBytes, [30000000, 40034304]);
  assert.equal(snapshots.candidate, true);
  assert.equal(snapshots.priority, 'ALTA');
  assert.ok(snapshots.reasons.includes('TABELA_VAZIA_COM_BYTES'));
});

test('dead ratio: piso no heap, teto no total; candidata ordenada por ganho', () => {
  // items sintético: deadRatio = 95033/100000 = 0,95033
  const items = buildMaintenancePreview(INVENTORY_ROWS, EXACT, {}).targetTables[0];
  assert.equal(items.estimateMethod, 'PG_STAT_DEAD_TUPLE_RATIO');
  assert.equal(items.deadRatio, 0.9503);
  assert.equal(items.gainRangeBytes[0], Math.round(200000000 * (95033 / 100000)));
  assert.equal(items.gainRangeBytes[1], Math.round(262119424 * (95033 / 100000)));
  const preview = buildMaintenancePreview(INVENTORY_ROWS, EXACT, {});
  assert.deepEqual(preview.candidates.map((c) => c.table),
    ['affiliate_discovery_items', 'affiliate_discovery_snapshots']);
  // offers/publications/price_history com dead ratio baixo não são candidatas.
  assert.ok(!preview.candidates.some((c) => c.table === 'offers'));
});

test('sem pg_stat: espaço morto de tabela com linhas não é inventado', () => {
  const rows = INVENTORY_ROWS.map((r) => ({ ...r, live_rows_est: null, dead_rows_est: null }));
  const preview = buildMaintenancePreview(rows, EXACT, { pgStatAvailable: false });
  const items = preview.targetTables[0];
  assert.equal(items.estimateMethod, 'SEM_PG_STAT');
  assert.deepEqual(items.gainRangeBytes, [null, null]);
  assert.equal(items.candidate, false);
  assert.equal(preview.totals.liveRowsEst, null);
  assert.match(preview.limitations[0], /pg_stat_user_tables indisponível/);
  // Tabela vazia segue estimável pela contagem exata.
  assert.equal(preview.targetTables[1].estimateMethod, 'EMPTY_TABLE_BYTES');
  assert.equal(preview.targetTables[1].candidate, true);
});

test('estimateBloat: casos de borda', () => {
  assert.deepEqual(
    estimateBloat({ totalBytes: 0, heapBytes: 0, liveRows: 0, deadRows: 0 }).deadBytesRange,
    [null, null]
  );
  const healthy = estimateBloat({ totalBytes: 1000000, heapBytes: 800000, liveRows: 1000, deadRows: 0 });
  assert.equal(healthy.deadRatio, 0);
  assert.deepEqual(healthy.deadBytesRange, [0, 0]);
});

test('wrapper e rota não contêm escrita: só SELECT, GET admin, sem flag de apply', async () => {
  const lib = await fs.readFile(new URL('../lib/maintenance-preview.js', import.meta.url), 'utf8');
  const route = await fs.readFile(new URL('../api/admin/maintenance-preview.js', import.meta.url), 'utf8');
  const stripComments = (s) => s.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  for (const source of [stripComments(lib), stripComments(route)]) {
    assert.doesNotMatch(source, /\b(VACUUM|TRUNCATE|DELETE\s+FROM|UPDATE\s+\w+\s+SET|INSERT\s+INTO|DROP\s+TABLE|ALTER\s+TABLE|CREATE\s+TABLE)\b/);
    assert.doesNotMatch(source, /apply\s*[:=]\s*true|_apply\b/);
  }
  assert.match(lib, /pg_stat_user_tables/);
  assert.match(lib, /count\(\*\)/);
  assert.match(route, /access = 'admin'/);
  assert.match(route, /methods = \['GET'\]/);
});
