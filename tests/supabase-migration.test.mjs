import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import {
  ALLOWED_RUN_IDS,
  DEFAULT_RUN_ID,
  MAX_PAYLOAD_BYTES,
  MIGRATION_SEQUENCES,
  MIGRATION_TABLES,
  MIGRATION_TABLES_WITHOUT_PK,
  MIGRATION_TABLE_ORDER,
  buildBatchSql,
  buildChecksumSql,
  buildCountsSql,
  buildSchemaColumnsSql,
  buildSequenceResetSql,
  buildSequenceStateSql,
  buildUpsertSql,
  buildUpsertSqlForTable,
  checkpointOf,
  compareTableState,
  isAllowedRunId,
  validateMigrationConfig
} from '../lib/supabase-migration.js';

test('migration run IDs are explicitly allowlisted', () => {
  assert.equal(isAllowedRunId('supabase-full-sync-20261203-pass1'), true);
  assert.equal(isAllowedRunId('supabase-full-sync-20261203-pass2'), true);
  assert.equal(isAllowedRunId('supabase-corte-20261226-pass1'), true);
  assert.equal(isAllowedRunId('supabase-corte-20261226-pass2'), true);
  assert.equal(isAllowedRunId('anything-else'), false);
  assert.equal(ALLOWED_RUN_IDS.size, 4);
  assert.equal(DEFAULT_RUN_ID, 'supabase-corte-20261226-pass1');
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
  assert.throws(() => buildChecksumSql('users'), /MIGRATION_TABLE_NOT_ALLOWED/);
  assert.throws(() => buildSequenceResetSql('users'), /MIGRATION_TABLE_NOT_ALLOWED/);
});

test('all migration columns are represented in the allowlist', () => {
  assert.equal(MIGRATION_TABLES.offers.columns.length, 41);
  assert.ok(MIGRATION_TABLES.offers.columns.includes('sub_id'));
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

// --- Frente D: 68 tabelas, ordem de FK, PK/checkpoint, sequences, dry-run ---

test('allowlist covers the 68 live tables exactly once', () => {
  assert.equal(MIGRATION_TABLE_ORDER.length, 68);
  assert.equal(new Set(MIGRATION_TABLE_ORDER).size, 68);
  assert.equal(Object.keys(MIGRATION_TABLES).length, 68);
  // Existe so na migration 022, nao esta no banco vivo: fora da allowlist.
  assert.equal(MIGRATION_TABLES.standalone_session_revocations, undefined);
  for (const name of [
    'media_generation_jobs', 'meli_notification_dispatch_state',
    'meli_notification_events', 'message_templates',
    'messaging_compliance_events', 'monitors', 'ingestion_batches', 'accounts'
  ]) {
    assert.ok(MIGRATION_TABLES[name], name);
  }
});

test('copy order is FK-safe: every dependency comes earlier', () => {
  assert.deepEqual(validateMigrationConfig(), []);
  const position = new Map(MIGRATION_TABLE_ORDER.map((name, index) => [name, index]));
  for (const name of MIGRATION_TABLE_ORDER) {
    for (const dependency of MIGRATION_TABLES[name].dependsOn) {
      assert.ok(position.get(dependency) < position.get(name), `${dependency} antes de ${name}`);
    }
  }
  assert.equal(MIGRATION_TABLE_ORDER[0], 'accounts');
  assert.ok(position.get('monitors') < position.get('offers'));
  assert.ok(position.get('schedules') < position.get('publications'));
  assert.ok(position.get('publications') < position.get('click_events'));
  assert.ok(position.get('offers') < position.get('offer_price_history'));
});

test('every table has a primary key checkpoint over its columns', () => {
  assert.deepEqual(MIGRATION_TABLES_WITHOUT_PK, []);
  for (const name of MIGRATION_TABLE_ORDER) {
    const config = MIGRATION_TABLES[name];
    assert.ok(config.primaryKey.length >= 1, name);
    for (const column of config.primaryKey) assert.ok(config.columns.includes(column), `${name}.${column}`);
    assert.deepEqual(checkpointOf(config), { mode: 'pk-offset', orderBy: config.primaryKey });
    assert.equal(new Set(config.columns).size, config.columns.length, name);
  }
  assert.deepEqual(MIGRATION_TABLES.connector_credential_bindings.primaryKey, ['provider', 'credential_slot']);
  assert.deepEqual(MIGRATION_TABLES.marketplace_oauth_states.primaryKey, ['state']);
  assert.deepEqual(MIGRATION_TABLES.radar_ai_copy_cache.primaryKey, ['cache_key']);
});

test('table without PK fails closed unless it declares a unique key', () => {
  const noKey = { primaryKey: [], batchSize: 10, dependsOn: [], columns: ['a', 'b'] };
  assert.throws(() => buildUpsertSqlForTable('sem_chave', noKey), /MIGRATION_TABLE_WITHOUT_CONFLICT_KEY/);
  assert.equal(checkpointOf(noKey).mode, 'blocked-no-key');
  const problems = validateMigrationConfig({ sem_chave: noKey });
  assert.ok(problems.some(problem => problem.includes('sem-pk-e-sem-unique-key')));

  const uniqueKey = { primaryKey: [], uniqueKey: ['a'], batchSize: 10, dependsOn: [], columns: ['a', 'b'] };
  assert.match(buildUpsertSqlForTable('com_unica', uniqueKey), /ON CONFLICT \("a"\) DO UPDATE/);
  assert.deepEqual(checkpointOf(uniqueKey), { mode: 'unique-key-offset', orderBy: ['a'] });
});

test('BIGSERIAL sequences are named for post-load reset', () => {
  assert.deepEqual(
    MIGRATION_SEQUENCES.map(entry => entry.sequence).sort(),
    [
      'activity_log_id_seq', 'click_events_id_seq', 'lead_events_id_seq',
      'meli_notification_events_id_seq', 'security_events_id_seq', 'webhook_events_id_seq'
    ]
  );
  for (const entry of MIGRATION_SEQUENCES) {
    assert.equal(entry.column, 'id');
    const sql = buildSequenceResetSql(entry.table);
    assert.match(sql, new RegExp("setval\\('public\\." + entry.sequence + "'::regclass"));
    assert.match(sql, /COALESCE\(max_id, 1\)/);
  }
  assert.throws(() => buildSequenceResetSql('accounts'), /MIGRATION_TABLE_WITHOUT_SEQUENCE/);
  assert.match(buildSequenceStateSql(['click_events']), /click_events_id_seq/);
  assert.throws(() => buildSequenceStateSql(['accounts']), /MIGRATION_NO_SEQUENCES/);
});

test('dry-run SQL is read-only and side-aware', () => {
  for (const name of MIGRATION_TABLE_ORDER) {
    const checksum = buildChecksumSql(name);
    assert.doesNotMatch(checksum, /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/i, name);
    assert.match(checksum, /set_config\('TimeZone', 'UTC', true\)/, name);
    assert.match(checksum, /jsonb_build_object\(/, name);
    for (const column of MIGRATION_TABLES[name].columns) {
      assert.ok(checksum.includes(`'${column}', t."${column}"`), `${name}.${column}`);
    }
  }
  assert.match(buildCountsSql(['accounts'], { schema: 'current' }), /FROM "accounts"$/);
  assert.match(buildCountsSql(['accounts']), /FROM public\."accounts"$/);
  assert.match(buildSchemaColumnsSql(['accounts'], { schema: 'current' }), /current_schema\(\)/);
  assert.match(buildSchemaColumnsSql(['accounts']), /table_schema = 'public'/);
  assert.throws(() => buildCountsSql([]), /MIGRATION_NO_TABLES/);
});

test('compareTableState flags missing dest table, drift and sync', () => {
  const columns = MIGRATION_TABLES.monitors.columns;
  const source = { exists: true, columns, primaryKey: ['id'], count: 2, checksum: 'abc' };
  const missing = compareTableState('monitors', source, { exists: false, columns: [], primaryKey: [] });
  assert.equal(missing.dest.exists, false);
  assert.equal(missing.readyToCopy, false);
  assert.equal(missing.inSync, false);
  assert.deepEqual(missing.dest.missingColumns, columns);

  const synced = compareTableState('monitors', source, { ...source });
  assert.equal(synced.schemaMatch, true);
  assert.equal(synced.countMatch, true);
  assert.equal(synced.checksumMatch, true);
  assert.equal(synced.inSync, true);
  assert.equal(synced.readyToCopy, true);

  const drift = compareTableState('monitors', source, {
    exists: true,
    columns: columns.filter(column => column !== 'external_source_id').concat('coluna_extra'),
    primaryKey: [],
    count: 0,
    checksum: 'def'
  });
  assert.deepEqual(drift.dest.missingColumns, ['external_source_id']);
  assert.deepEqual(drift.dest.extraColumns, ['coluna_extra']);
  assert.equal(drift.dest.primaryKeyMatches, false);
  assert.equal(drift.readyToCopy, false);
  assert.equal(drift.inSync, false);
});

test('DDL das 6 tabelas: idempotente, RLS ligado, FK offers NOT VALID ate a copia', async () => {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE public.accounts (id TEXT PRIMARY KEY);
    CREATE TABLE public.categories (id TEXT PRIMARY KEY, account_id TEXT, UNIQUE (account_id, id));
    CREATE TABLE public.offers (id TEXT PRIMARY KEY, account_id TEXT, source_monitor_id TEXT);
    INSERT INTO public.accounts VALUES ('a1');
    INSERT INTO public.categories VALUES ('c1', 'a1');
    INSERT INTO public.offers VALUES ('o1', 'a1', 'm1');
  `);
  const ddl = fs.readFileSync(new URL('../supabase/migrations/20261226_corte_6_tabelas.sql', import.meta.url), 'utf8');
  await db.exec(ddl);
  await db.exec(ddl); // segunda aplicacao nao pode falhar
  const tables = await db.query(
    "SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' AND tablename IN " +
    "('monitors','media_generation_jobs','messaging_compliance_events','meli_notification_events'," +
    "'meli_notification_dispatch_state','message_templates') ORDER BY tablename"
  );
  assert.equal(tables.rows.length, 6);
  assert.ok(tables.rows.every(row => row.rowsecurity === true));
  // offers ja populada + monitors vazia: a FK nasce NOT VALID e so valida
  // depois que o migrador copiar monitors.
  let fk = await db.query("SELECT convalidated FROM pg_constraint WHERE conname = 'fk_offer_tenant_monitor'");
  assert.equal(fk.rows[0].convalidated, false);
  await assert.rejects(db.exec('ALTER TABLE public.offers VALIDATE CONSTRAINT fk_offer_tenant_monitor'));
  await db.exec("INSERT INTO public.monitors (id, name, account_id) VALUES ('m1', 'Monitor 1', 'a1')");
  await db.exec('ALTER TABLE public.offers VALIDATE CONSTRAINT fk_offer_tenant_monitor');
  fk = await db.query("SELECT convalidated FROM pg_constraint WHERE conname = 'fk_offer_tenant_monitor'");
  assert.equal(fk.rows[0].convalidated, true);
  await db.close();
});

test('upsert + checkpoint + checksum + sequence reset rodam em Postgres real (PGlite)', async () => {
  const db = new PGlite();
  const config = MIGRATION_TABLES.click_events;
  const columnDefs = config.columns
    .map(column => `"${column}" ${column === 'id' ? 'BIGSERIAL PRIMARY KEY' : 'TEXT'}`)
    .join(', ');
  await db.exec(`
    CREATE SCHEMA private;
    CREATE TABLE private.radar_full_migration_batches (
      run_id TEXT, table_name TEXT, source_offset INT, source_rows INT,
      inserted_rows INT, payload_md5 TEXT, created_at TIMESTAMPTZ DEFAULT now()
    );
    CREATE TABLE public.click_events (${columnDefs});
  `);
  const payload = JSON.stringify([
    { id: 10, account_id: 'a1', publication_id: 'p1', offer_id: 'o1', group_id: 'g1', marketplace: 'shopee', occurred_at: null },
    { id: 20, account_id: 'a1', publication_id: 'p2', offer_id: 'o2', group_id: 'g1', marketplace: 'meli', occurred_at: null }
  ]);
  const batchSql = buildBatchSql('click_events');
  let result = await db.query(batchSql, [payload, 'supabase-corte-20261226-pass1', 'click_events', 0, 2]);
  assert.equal(Number(result.rows[0].inserted_rows), 2);
  assert.equal(Number(result.rows[0].checkpoint_rows), 1);
  // Reexecucao identica: nada inserido nem atualizado (guarda IS DISTINCT FROM).
  result = await db.query(batchSql, [payload, 'supabase-corte-20261226-pass1', 'click_events', 0, 2]);
  assert.equal(Number(result.rows[0].affected_rows), 0);
  // Linha alterada na fonte: atualiza so ela.
  const changed = JSON.stringify([
    { id: 10, account_id: 'a1', publication_id: 'p1', offer_id: 'o1', group_id: 'g1', marketplace: 'amazon', occurred_at: null },
    { id: 20, account_id: 'a1', publication_id: 'p2', offer_id: 'o2', group_id: 'g1', marketplace: 'meli', occurred_at: null }
  ]);
  result = await db.query(batchSql, [changed, 'supabase-corte-20261226-pass1', 'click_events', 0, 2]);
  assert.equal(Number(result.rows[0].affected_rows), 1);
  assert.equal(Number(result.rows[0].inserted_rows), 0);

  // Checksum igual nos dois fusos de sessao e sensivel a mudanca de dado.
  await db.exec("SET TimeZone = 'America/Sao_Paulo'");
  const checksumA = (await db.query(buildChecksumSql('click_events'))).rows[0];
  await db.exec("SET TimeZone = 'Asia/Tokyo'");
  const checksumB = (await db.query(buildChecksumSql('click_events'))).rows[0];
  assert.equal(checksumA.checksum, checksumB.checksum);
  assert.equal(Number(checksumA.row_count), 2);
  await db.exec("UPDATE public.click_events SET marketplace = 'outro' WHERE id = 20");
  const checksumC = (await db.query(buildChecksumSql('click_events'))).rows[0];
  assert.notEqual(checksumC.checksum, checksumA.checksum);

  // Sequence atras dos ids copiados -> reset para MAX(id).
  const state = (await db.query(buildSequenceStateSql(['click_events']))).rows[0];
  assert.equal(Number(state.max_id), 20);
  const reset = (await db.query(buildSequenceResetSql('click_events'))).rows[0];
  assert.equal(Number(reset.sequence_value), 20);
  const next = await db.query(
    "INSERT INTO public.click_events (account_id) VALUES ('a1') RETURNING id"
  );
  assert.equal(Number(next.rows[0].id), 21);
  await db.close();
});
