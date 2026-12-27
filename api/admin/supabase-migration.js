import { db as sourceDb } from 'hatchable';
import { db as supabaseDb } from 'lib/supabase-db.js';
import {
  ALLOWED_RUN_IDS,
  DEFAULT_RUN_ID,
  MAX_BATCHES_PER_CALL,
  MAX_PAYLOAD_BYTES,
  MIGRATION_CONFIRMATION,
  MIGRATION_ENABLED,
  MIGRATION_SEQUENCES,
  MIGRATION_TABLES,
  MIGRATION_TABLES_WITHOUT_PK,
  MIGRATION_TABLE_ORDER,
  buildBatchSql,
  buildChecksumSql,
  buildCountsSql,
  buildKeyColumnUsageSql,
  buildPrimaryKeyConstraintsSql,
  buildSchemaColumnsSql,
  buildSchemaPrimaryKeysSql,
  buildSequenceResetSql,
  buildSequenceStateSql,
  checkpointOf,
  checksumBatchSizeOf,
  compareTableState,
  isAllowedRunId,
  validateMigrationConfig
} from 'lib/supabase-migration.js';

export const access = 'admin';
export const methods = ['GET', 'POST'];

function integer(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

async function getNextOffset(runId, tableName) {
  const result = await supabaseDb.query(
    'SELECT COALESCE(MAX(source_offset + source_rows), 0)::int AS next_offset FROM private.radar_full_migration_batches WHERE run_id=$1 AND table_name=$2',
    [runId, tableName]
  );
  return Number(result.rows?.[0]?.next_offset || 0);
}

async function getStatus(runId) {
  const result = await supabaseDb.query(
    'SELECT table_name, count(*)::int AS batches, sum(source_rows)::int AS source_rows, sum(inserted_rows)::int AS inserted_rows, max(source_offset + source_rows)::int AS next_offset, max(created_at) AS last_batch_at FROM private.radar_full_migration_batches WHERE run_id=$1 GROUP BY table_name ORDER BY table_name',
    [runId]
  );
  return result.rows || [];
}

async function sourceCount(tableName) {
  const result = await sourceDb.query('SELECT count(*)::int AS count FROM "' + tableName + '"');
  return Number(result.rows?.[0]?.count || 0);
}

async function readBatch(tableName, config, limit, offset) {
  const orderBy = checkpointOf(config).orderBy.map(column => '"' + column + '"').join(', ');
  const sql = 'SELECT COALESCE(json_agg(row_to_json(src))::text, \'[]\') AS payload FROM (SELECT * FROM "' +
    tableName + '" ORDER BY ' + orderBy + ' LIMIT $1 OFFSET $2) src';
  const result = await sourceDb.query(sql, [limit, offset]);
  return String(result.rows?.[0]?.payload || '[]');
}

// --- Dry-run / reconciliacao: somente SELECT nos dois lados ---

function selectedTables(body) {
  if (body.tables === undefined) return [...MIGRATION_TABLE_ORDER];
  if (!Array.isArray(body.tables) || !body.tables.length) return null;
  const names = body.tables.map(value => String(value));
  if (names.some(name => !MIGRATION_TABLES[name])) return null;
  return MIGRATION_TABLE_ORDER.filter(name => names.includes(name));
}

async function readSideSchema(db, tableNames, side) {
  const columnsResult = await db.query(
    buildSchemaColumnsSql(tableNames, { schema: side === 'source' ? 'current' : 'public' })
  );
  const byTable = new Map(tableNames.map(name => [name, { exists: false, columns: [], primaryKey: [], columnTypes: {} }]));
  for (const row of columnsResult.rows || []) {
    const entry = byTable.get(row.table_name);
    if (!entry) continue;
    entry.exists = true;
    entry.columns.push(row.column_name);
    entry.columnTypes[row.column_name] = row.udt_name;
  }
  if (side === 'dest') {
    const pkResult = await db.query(buildSchemaPrimaryKeysSql(tableNames));
    for (const row of pkResult.rows || []) byTable.get(row.table_name)?.primaryKey.push(row.column_name);
  } else {
    // Fonte sem JOIN em information_schema (statement timeout na hospedagem).
    const constraints = await db.query(buildPrimaryKeyConstraintsSql(tableNames));
    const pkConstraints = new Set((constraints.rows || []).map(row => row.constraint_name));
    const usage = await db.query(buildKeyColumnUsageSql(tableNames));
    for (const row of usage.rows || []) {
      if (pkConstraints.has(row.constraint_name)) {
        byTable.get(row.table_name)?.primaryKey.push(row.column_name);
      }
    }
  }
  return byTable;
}

async function readSideCounts(db, schemaByTable, side) {
  const existing = [...schemaByTable.entries()].filter(([, entry]) => entry.exists).map(([name]) => name);
  if (!existing.length) return;
  const result = await db.query(buildCountsSql(existing, { schema: side === 'source' ? 'current' : 'public' }));
  for (const row of result.rows || []) {
    const entry = schemaByTable.get(row.table_name);
    if (entry) entry.count = Number(row.row_count);
  }
}

async function readSideChecksums(db, schemaByTable, side, errors, range = {}) {
  const rangeOffset = Number.isInteger(range.offset) && range.offset >= 0 ? range.offset : 0;
  const maxBatches = Number.isInteger(range.maxBatches) && range.maxBatches >= 1 ? range.maxBatches : null;
  const batchSizeOverride = Number.isInteger(range.batchSize) && range.batchSize >= 100 && range.batchSize <= 50000
    ? range.batchSize : null;
  for (const [name, entry] of schemaByTable) {
    if (!entry.exists) continue;
    // Sem as colunas da allowlist o checksum nao e comparavel; o diff de
    // schema ja aponta o problema sem gastar a varredura inteira.
    const missing = MIGRATION_TABLES[name].columns.filter(column => !entry.columns.includes(column));
    if (missing.length) {
      errors.push({ side, table: name, phase: 'checksum-skipped-missing-columns', missingColumns: missing });
      continue;
    }
    // Lotes ordenados pela PK (COLLATE "C" nas chaves textuais): tabelas
    // grandes (affiliate_discovery_items/snapshots) nao estouram o
    // statement timeout de uma varredura unica. O checksum final e a
    // concatenacao dos checksums dos lotes, identica nos dois lados se
    // conteudo e contagem forem iguais.
    const batchSize = batchSizeOverride || checksumBatchSizeOf(name);
    const batchChecksums = [];
    let scanned = 0;
    try {
      for (let offset = rangeOffset; maxBatches === null || batchChecksums.length < maxBatches; offset += batchSize) {
        const result = await db.query(buildChecksumSql(name, MIGRATION_TABLES[name], {
          schema: side === 'source' ? 'current' : 'public',
          columnTypes: entry.columnTypes,
          limit: batchSize,
          offset
        }));
        const batchRows = Number(result.rows?.[0]?.row_count || 0);
        batchChecksums.push(result.rows?.[0]?.checksum || null);
        scanned += batchRows;
        if (batchRows < batchSize) break;
      }
      entry.checksum = batchChecksums.join(':');
      entry.checksumBatches = batchChecksums.length;
      entry.checksumRange = { offset: rangeOffset, batchSize, scannedRows: scanned };
      if (entry.count === undefined && rangeOffset === 0 && maxBatches === null) entry.count = scanned;
    } catch (error) {
      entry.checksum = null;
      entry.checksumBatches = batchChecksums.length;
      errors.push({
        side, table: name, phase: 'checksum',
        offset: rangeOffset + batchChecksums.length * batchSize,
        code: String(error?.code || 'CHECKSUM_FAILED'),
        message: String(error?.message || '').slice(0, 300)
      });
    }
  }
}

async function dryRun(body, runId) {
  const tableNames = selectedTables(body);
  if (!tableNames) return { status: 400, payload: { ok: false, code: 'MIGRATION_TABLE_NOT_ALLOWED' } };
  const withChecksum = body.checksum !== false;
  // Faixa de checksum para tabelas grandes nao estourarem o timeout do
  // gateway numa chamada so: checksumOffset (linhas), checksumMaxBatches
  // e checksumBatchSize recortam o trabalho por chamada; quem chama
  // compara faixa a faixa entre os lados.
  const checksumRange = {
    offset: body.checksumOffset,
    maxBatches: body.checksumMaxBatches,
    batchSize: body.checksumBatchSize
  };
  const errors = [];
  const sides = {};
  await Promise.all([['source', sourceDb], ['dest', supabaseDb]].map(async ([side, db]) => {
    try {
      sides[side] = await readSideSchema(db, tableNames, side);
    } catch (error) {
      errors.push({ side, phase: 'schema', code: String(error?.code || 'SCHEMA_READ_FAILED') });
      sides[side] = new Map(tableNames.map(name => [name, { exists: false, columns: [], primaryKey: [], columnTypes: {} }]));
      return;
    }
    try {
      await readSideCounts(db, sides[side], side);
    } catch (error) {
      errors.push({ side, phase: 'counts', code: String(error?.code || 'COUNT_FAILED') });
    }
    if (withChecksum) await readSideChecksums(db, sides[side], side, errors, checksumRange);
  }));

  let checkpointByTable = new Map();
  try {
    checkpointByTable = new Map((await getStatus(runId)).map(row => [row.table_name, row]));
  } catch (error) {
    errors.push({ side: 'dest', phase: 'checkpoint-status', code: String(error?.code || 'STATUS_FAILED') });
  }

  let sequences = [];
  if (body.includeSequences !== false) {
    const existingSequenceTables = MIGRATION_SEQUENCES
      .map(entry => entry.table)
      .filter(name => tableNames.includes(name) && sides.dest.get(name)?.exists);
    if (existingSequenceTables.length) {
      try {
        const result = await supabaseDb.query(buildSequenceStateSql(existingSequenceTables));
        sequences = (result.rows || []).map(row => ({
          table: row.table_name,
          sequence: row.sequence_name,
          lastValue: row.last_value === null ? null : Number(row.last_value),
          isCalled: Boolean(row.is_called),
          maxId: row.max_id === null ? null : Number(row.max_id),
          needsReset: row.max_id !== null &&
            (!row.is_called || Number(row.last_value) < Number(row.max_id))
        }));
      } catch (error) {
        errors.push({ side: 'dest', phase: 'sequences', code: String(error?.code || 'SEQUENCE_STATE_FAILED') });
      }
    }
  }

  const tables = tableNames.map(name => {
    const compared = compareTableState(name, sides.source.get(name), sides.dest.get(name));
    const checkpoint = checkpointByTable.get(name);
    compared.checkpoint.nextOffset = checkpoint ? Number(checkpoint.next_offset || 0) : 0;
    compared.checkpoint.batches = checkpoint ? Number(checkpoint.batches || 0) : 0;
    compared.remainingRows = compared.source.count === null
      ? null
      : Math.max(0, compared.source.count - compared.checkpoint.nextOffset);
    return compared;
  });

  return {
    status: 200,
    payload: {
      ok: true,
      readOnly: true,
      action: 'dry-run',
      runId,
      checksum: withChecksum,
      checksumRange: {
        offset: Number.isInteger(checksumRange.offset) ? checksumRange.offset : 0,
        maxBatches: Number.isInteger(checksumRange.maxBatches) ? checksumRange.maxBatches : null,
        batchSize: Number.isInteger(checksumRange.batchSize) ? checksumRange.batchSize : null
      },
      configProblems: validateMigrationConfig(),
      summary: {
        tables: tables.length,
        destMissing: tables.filter(table => !table.dest.exists).map(table => table.table),
        sourceMissing: tables.filter(table => !table.source.exists).map(table => table.table),
        schemaMismatch: tables.filter(table => !table.schemaMatch).map(table => table.table),
        typeMismatch: tables.filter(table => table.typeMismatches.length).map(table => table.table),
        countMismatch: tables.filter(table => !table.countMatch).map(table => table.table),
        checksumMismatch: withChecksum
          ? tables.filter(table => !table.checksumMatch).map(table => table.table)
          : null,
        inSync: tables.filter(table => table.inSync).length,
        sequencesNeedingReset: sequences.filter(entry => entry.needsReset).map(entry => entry.sequence)
      },
      sequences,
      tables,
      errors
    }
  };
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      return res.json({
        ok: true,
        readOnly: true,
        enabled: MIGRATION_ENABLED,
        defaultRunId: DEFAULT_RUN_ID,
        runIds: [...ALLOWED_RUN_IDS],
        maxBatchesPerCall: MAX_BATCHES_PER_CALL,
        maxPayloadBytes: MAX_PAYLOAD_BYTES,
        tableCount: MIGRATION_TABLE_ORDER.length,
        tablesWithoutPrimaryKey: MIGRATION_TABLES_WITHOUT_PK,
        sequences: MIGRATION_SEQUENCES,
        configProblems: validateMigrationConfig(),
        tables: MIGRATION_TABLE_ORDER.map((name, index) => ({
          order: index + 1,
          name,
          primaryKey: MIGRATION_TABLES[name].primaryKey,
          dependsOn: MIGRATION_TABLES[name].dependsOn,
          checkpoint: checkpointOf(MIGRATION_TABLES[name]),
          sequence: MIGRATION_TABLES[name].sequence?.name || null,
          batchSize: MIGRATION_TABLES[name].batchSize,
          columns: MIGRATION_TABLES[name].columns.length
        }))
      });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const action = String(body.action || '');
    const runId = String(body.runId || DEFAULT_RUN_ID);
    if (!isAllowedRunId(runId)) {
      return res.status(400).json({ ok: false, code: 'MIGRATION_RUN_ID_NOT_ALLOWED' });
    }

    if (action === 'status') {
      return res.json({ ok: true, runId, tables: await getStatus(runId) });
    }

    // Dry-run e somente leitura nos dois lados: sem confirmacao, sem escrita.
    if (action === 'dry-run') {
      const { status, payload } = await dryRun(body, runId);
      return res.status(status).json(payload);
    }

    if (!MIGRATION_ENABLED) {
      return res.status(410).json({ ok: false, code: 'MIGRATION_DISABLED' });
    }
    if (!['run', 'probe', 'sequences'].includes(action) || body.confirm !== MIGRATION_CONFIRMATION) {
      return res.status(400).json({ ok: false, code: 'MIGRATION_CONFIRMATION_REQUIRED' });
    }

    // Ajuste pos-carga das sequences BIGSERIAL no destino (setval = MAX(id)).
    if (action === 'sequences') {
      const requested = body.tables === undefined
        ? MIGRATION_SEQUENCES.map(entry => entry.table)
        : selectedTables(body);
      if (!requested) {
        return res.status(400).json({ ok: false, code: 'MIGRATION_TABLE_NOT_ALLOWED' });
      }
      const targets = requested.filter(name => MIGRATION_TABLES[name].sequence);
      const adjusted = [];
      for (const name of targets) {
        const result = await supabaseDb.query(buildSequenceResetSql(name));
        const row = result.rows?.[0] || {};
        adjusted.push({
          table: name,
          sequence: MIGRATION_TABLES[name].sequence.name,
          sequenceValue: row.sequence_value === null || row.sequence_value === undefined
            ? null : Number(row.sequence_value),
          maxId: row.max_id === null || row.max_id === undefined ? null : Number(row.max_id)
        });
      }
      return res.json({ ok: true, action: 'sequences', runId, adjusted });
    }

    const tableName = String(body.table || '');
    const config = MIGRATION_TABLES[tableName];
    if (!config) {
      return res.status(400).json({ ok: false, code: 'MIGRATION_TABLE_NOT_ALLOWED' });
    }

    if (action === 'probe') {
      const payload = await readBatch(tableName, config, 2, 0);
      const probe = await supabaseDb.query(
        "SELECT jsonb_typeof(($1::jsonb #>> '{}')::jsonb) AS json_type, CASE WHEN jsonb_typeof(($1::jsonb #>> '{}')::jsonb)='array' THEN jsonb_array_length(($1::jsonb #>> '{}')::jsonb) ELSE NULL END AS array_length",
        [payload]
      );
      return res.json({
        ok: true,
        table: tableName,
        payloadBytes: new TextEncoder().encode(payload).length,
        payloadPrefix: payload.slice(0, 2),
        jsonType: probe.rows?.[0]?.json_type || null,
        arrayLength: probe.rows?.[0]?.array_length ?? null
      });
    }

    const maxBatches = integer(body.maxBatches, 1, 1, MAX_BATCHES_PER_CALL);
    const requestedLimit = integer(body.limit, config.batchSize, 1, config.batchSize);
    let offset = Number.isInteger(body.offset) && body.offset >= 0
      ? body.offset
      : await getNextOffset(runId, tableName);
    const totalSourceRows = await sourceCount(tableName);
    const batches = [];
    let processedRows = 0;
    let insertedRows = 0;
    let updatedRows = 0;
    let done = offset >= totalSourceRows;

    for (let index = 0; index < maxBatches && !done; index += 1) {
      const existing = await supabaseDb.query(
        'SELECT source_rows FROM private.radar_full_migration_batches WHERE run_id=$1 AND table_name=$2 AND source_offset=$3 ORDER BY created_at DESC LIMIT 1',
        [runId, tableName, offset]
      );
      if (existing.rows?.length) {
        offset += Number(existing.rows[0].source_rows || 0);
        done = offset >= totalSourceRows;
        continue;
      }

      let limit = requestedLimit;
      let payload = '';
      let rows = [];
      for (let attempt = 0; attempt < 8; attempt += 1) {
        payload = await readBatch(tableName, config, limit, offset);
        const payloadBytes = new TextEncoder().encode(payload).length;
        rows = JSON.parse(payload);
        if (!Array.isArray(rows)) {
          return res.status(502).json({ ok: false, code: 'MIGRATION_SOURCE_PAYLOAD_INVALID', table: tableName });
        }
        if (payloadBytes <= MAX_PAYLOAD_BYTES || rows.length <= 1) break;
        limit = Math.max(1, Math.floor(limit / 2));
      }

      const payloadBytes = new TextEncoder().encode(payload).length;
      if (payloadBytes > MAX_PAYLOAD_BYTES) {
        return res.status(413).json({ ok: false, code: 'MIGRATION_BATCH_TOO_LARGE', table: tableName, offset, payloadBytes });
      }
      if (!rows.length) {
        done = true;
        break;
      }

      const upsert = await supabaseDb.query(buildBatchSql(tableName), [payload, runId, tableName, offset, rows.length]);
      const summary = upsert.rows?.[0] || {};
      const affected = Number(summary.affected_rows || 0);
      const inserted = Number(summary.inserted_rows || 0);
      const updated = Math.max(0, affected - inserted);
      if (Number(summary.checkpoint_rows || 0) !== 1) {
        throw Object.assign(new Error('MIGRATION_CHECKPOINT_NOT_RECORDED'), { code: 'MIGRATION_CHECKPOINT_NOT_RECORDED' });
      }

      batches.push({
        offset,
        sourceRows: rows.length,
        insertedRows: inserted,
        updatedRows: updated,
        affectedRows: affected,
        payloadBytes
      });
      processedRows += rows.length;
      insertedRows += inserted;
      updatedRows += updated;
      offset += rows.length;
      done = offset >= totalSourceRows || rows.length < limit;
    }

    return res.json({
      ok: true,
      runId,
      table: tableName,
      order: MIGRATION_TABLE_ORDER.indexOf(tableName) + 1,
      sourceRows: totalSourceRows,
      processedRows,
      insertedRows,
      updatedRows,
      nextOffset: offset,
      done,
      batches
    });
  } catch (error) {
    return res.status(error?.status || 503).json({
      ok: false,
      code: String(error?.code || 'SUPABASE_MIGRATION_FAILED'),
      requestId: error?.requestId || null
    });
  }
}
