import { db, getDbProvider } from 'lib/radar-db.js';
import { SUPABASE_FREE_STORAGE_LIMIT_MB } from 'lib/data-limits.js';
import { buildMaintenancePreview, MAINTENANCE_TARGET_TABLES } from 'lib/maintenance-preview-core.js';

// Preview de manutenção somente leitura (frente 2, aprovado por Emerson
// em 2026-12-29, "Faça tudo"): vigia o bloat do banco vivo roteado por
// lib/radar-db.js, no mesmo padrão de lib/data-limits.js (readiness) e
// lib/media-retention.js (preview). Só SELECT: sem DDL, sem
// VACUUM/TRUNCATE, sem flag de apply, sem redeploy de Edge
// Function/segredo. Se pg_stat_user_tables não estiver acessível pela
// ponte, cai para a consulta sem pg_stat e nomeia a limitação na
// resposta (espaço morto de tabela com linhas fica [null,null]).

const BASE_SELECT = `
  SELECT t.table_name,
    pg_total_relation_size(quote_ident(t.table_name))::bigint AS total_bytes,
    pg_relation_size(quote_ident(t.table_name))::bigint AS heap_bytes,
    pg_indexes_size(quote_ident(t.table_name))::bigint AS index_bytes`;

const BASE_WHERE = `
  WHERE t.table_schema = current_schema()
    AND t.table_type = 'BASE TABLE'
    AND t.table_name NOT LIKE '\\\\_\\\\_%'
  ORDER BY total_bytes DESC`;

const RICH_SQL = `${BASE_SELECT},
    COALESCE(s.n_live_tup, 0)::bigint AS live_rows_est,
    COALESCE(s.n_dead_tup, 0)::bigint AS dead_rows_est,
    s.last_vacuum, s.last_autovacuum, s.last_analyze, s.last_autoanalyze
  FROM information_schema.tables t
  LEFT JOIN pg_stat_user_tables s
    ON s.schemaname = current_schema() AND s.relname = t.table_name
  ${BASE_WHERE}`;

const FALLBACK_SQL = `${BASE_SELECT},
    NULL::bigint AS live_rows_est,
    NULL::bigint AS dead_rows_est,
    NULL::timestamptz AS last_vacuum, NULL::timestamptz AS last_autovacuum,
    NULL::timestamptz AS last_analyze, NULL::timestamptz AS last_autoanalyze
  FROM information_schema.tables t
  ${BASE_WHERE}`;

export async function maintenancePreview({ connection = db, providerOverride = null } = {}) {
  let rows;
  let pgStatAvailable = true;
  try {
    rows = (await connection.query(RICH_SQL)).rows;
  } catch {
    pgStatAvailable = false;
    rows = (await connection.query(FALLBACK_SQL)).rows;
  }
  // Contagem exata só das 5 tabelas-alvo (identificadores fixos da
  // allowlist do núcleo, nunca entrada do usuário).
  const exactCounts = {};
  for (const table of MAINTENANCE_TARGET_TABLES) {
    if (!rows.some((r) => r.table_name === table)) continue;
    const result = await connection.query(`SELECT count(*)::bigint AS n FROM "${table}"`);
    exactCounts[table] = Number(result.rows[0].n);
  }
  const provider = (providerOverride || (await getDbProvider())) === 'SUPABASE' ? 'SUPABASE' : 'HATCHABLE';
  // Mesmo teto conhecido do readiness (lib/data-limits.js): Supabase Free
  // 500 MB; Hatchable sem teto de bytes conhecido (null, não inventado).
  const storageLimitBytes = provider === 'SUPABASE' ? SUPABASE_FREE_STORAGE_LIMIT_MB * 1024 * 1024 : null;
  return buildMaintenancePreview(rows, exactCounts, { provider, storageLimitBytes, pgStatAvailable });
}
