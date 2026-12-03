import { db as sourceDb } from 'hatchable';
import { db as supabaseDb } from 'lib/supabase-db.js';
import {
  ALLOWED_RUN_IDS,
  DEFAULT_RUN_ID,
  MAX_BATCHES_PER_CALL,
  MAX_PAYLOAD_BYTES,
  MIGRATION_CONFIRMATION,
  MIGRATION_ENABLED,
  MIGRATION_TABLES,
  buildUpsertSql,
  isAllowedRunId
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
  const orderBy = config.primaryKey.map(column => '"' + column + '"').join(', ');
  const sql = 'SELECT COALESCE(json_agg(row_to_json(src))::text, \'[]\') AS payload FROM (SELECT * FROM "' +
    tableName + '" ORDER BY ' + orderBy + ' LIMIT $1 OFFSET $2) src';
  const result = await sourceDb.query(sql, [limit, offset]);
  return String(result.rows?.[0]?.payload || '[]');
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
        tables: Object.entries(MIGRATION_TABLES).map(([name, config]) => ({
          name,
          primaryKey: config.primaryKey,
          batchSize: config.batchSize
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

    if (!MIGRATION_ENABLED) {
      return res.status(410).json({ ok: false, code: 'MIGRATION_DISABLED' });
    }
    if (!['run', 'probe'].includes(action) || body.confirm !== MIGRATION_CONFIRMATION) {
      return res.status(400).json({ ok: false, code: 'MIGRATION_CONFIRMATION_REQUIRED' });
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

      const upsert = await supabaseDb.query(buildUpsertSql(tableName), [payload]);
      const affected = Number(upsert.rowCount ?? upsert.rows?.length ?? 0);
      const inserted = (upsert.rows || []).reduce((sum, row) => sum + (Number(row.inserted) || 0), 0);
      const updated = Math.max(0, affected - inserted);

      await supabaseDb.query(
        'INSERT INTO private.radar_full_migration_batches(run_id, table_name, source_offset, source_rows, inserted_rows, payload_md5) VALUES($1,$2,$3,$4,$5,md5($6::text))',
        [runId, tableName, offset, rows.length, inserted, payload]
      );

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