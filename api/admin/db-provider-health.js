import { db, getDbProvider } from 'lib/radar-db.js';
import { db as supabaseDb } from 'lib/supabase-db.js';

export const access = 'admin';
export const methods = ['GET'];

export default async function handler(req, res) {
  try {
    const provider = await getDbProvider();
    if (String(req.query?.probe || '') === 'supabase-transaction') {
      const transaction = await supabaseDb.transaction([
        { sql: 'SELECT 1::int AS probe_one', params: [] },
        { sql: 'SELECT 2::int AS probe_two', params: [] }
      ]);
      const valid = transaction.results?.length === 2 &&
        transaction.results[0].rows?.[0]?.probe_one === 1 &&
        transaction.results[1].rows?.[0]?.probe_two === 2;
      return res.json({
        ok: valid,
        provider,
        supabaseBridge: valid ? 'OK' : 'INVALID_TRANSACTION_RESPONSE',
        transactionResults: transaction.results?.length || 0
      });
    }

    const result = await db.query('SELECT 1 AS database_adapter_ok');
    return res.json({
      ok: result.rows?.[0]?.database_adapter_ok === 1,
      provider,
      rowCount: result.rowCount ?? 0
    });
  } catch (error) {
    return res.status(error?.status || 503).json({
      ok: false,
      provider: 'UNKNOWN',
      code: String(error?.code || 'DATABASE_ADAPTER_ERROR')
    });
  }
}