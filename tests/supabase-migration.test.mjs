import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_RUN_IDS,
  MAX_PAYLOAD_BYTES,
  MIGRATION_TABLES,
  buildBatchSql,
  buildUpsertSql,
  isAllowedRunId
} from '../lib/supabase-migration.js';

test('migration run IDs are explicitly allowlisted', () => {
  assert.equal(isAllowedRunId('supabase-full-sync-20261203-pass1'), true);
  assert.equal(isAllowedRunId('supabase-full-sync-20261203-pass2'), true);
  assert.equal(isAllowedRunId('anything-else'), false);
  assert.equal(ALLOWED_RUN_IDS.size, 2);
});

test('single-column primary keys produce a guarded upsert', () => {
  const sql = buildUpsertSql('offers');
  assert.match(sql, /ON CONFLICT \("id"\) DO UPDATE/);
  assert.match(sql, /IS DISTINCT FROM/);
  assert.match(sql, /RETURNING \(xmax=0\)::int AS inserted/);
});

test('composite primary keys are preserved', () => {
  const sql = buildUpsertSql('shopee_discovery_cursors');
  assert.match(sql, /ON CONFLICT \("account_id", "discovery_key", "sort_type"\)/);
});

test('unknown tables are rejected', () => {
  assert.throws(() => buildUpsertSql('users'), /MIGRATION_TABLE_NOT_ALLOWED/);
});

test('all migration columns are represented in the allowlist', () => {
  assert.equal(MIGRATION_TABLES.offers.columns.length, 40);
  assert.equal(MIGRATION_TABLES.affiliate_discovery_items.columns.length, 26);
  assert.ok(MAX_PAYLOAD_BYTES > 0 && MAX_PAYLOAD_BYTES < 1_000_000);
});


test('batch upsert and checkpoint are atomic in one SQL statement', () => {
  const sql = buildBatchSql('offers');
  assert.match(sql, /^WITH upserted AS/);
  assert.match(sql, /INSERT INTO private\.radar_full_migration_batches/);
  assert.match(sql, /checkpoint_rows/);
  assert.match(sql, /md5\(\$1::text\)/);
});
