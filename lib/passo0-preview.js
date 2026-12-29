import { db, getDbProvider } from 'lib/radar-db.js';
import { buildPasso0Preview, PASSO0_TARGET_TABLES } from 'lib/passo0-preview-core.js';

// Passo 0 somente leitura (aprovado por Emerson em 2026-12-29, opção 3
// do Chopper): mede o banco vivo roteado por lib/radar-db.js no mesmo
// padrão do preview de manutenção (lib/maintenance-preview.js). Só
// SELECT: sem DDL, sem TRUNCATE/VACUUM, sem flag de apply, sem
// redeploy de Edge Function/segredo novo ou estacionado.
//
// A ponte atual (radar-db-bridge) só aceita SELECT/INSERT/UPDATE/
// DELETE/WITH/VALUES e, segundo levantamento anterior, bloqueia DDL e
// parte dos catálogos. Cada medição de catálogo é tentada isolada e,
// se bloqueada, volta proven:false com a limitação nomeada — sem
// forçar, sem inventar 0 e sem derrubar o restante da rota. O erro
// bruto nunca é exposto (pode carregar detalhe interno); só a classe
// do bloqueio é nomeada.

const RELATIONS_SQL = `
  SELECT t.table_name,
    pg_total_relation_size(quote_ident(t.table_name))::bigint AS total_bytes
  FROM information_schema.tables t
  WHERE t.table_schema = current_schema()
    AND t.table_type = 'BASE TABLE'
    AND t.table_name NOT LIKE '\\\\_\\\\_%'
  ORDER BY total_bytes DESC`;

const DATABASE_SIZE_SQL = `
  SELECT pg_database_size(current_database())::bigint AS bytes`;

// FKs apontando para affiliate_discovery_snapshots: primeiro
// pg_constraint/pg_class, depois information_schema como alternativa.
// As duas são SELECT de catálogo; se a ponte bloquear as duas, o
// campo fica não provado (null), nunca 0.
const FK_PG_CONSTRAINT_SQL = `
  SELECT con.conname AS constraint_name,
    src.relname AS source_table,
    tgt.relname AS target_table
  FROM pg_constraint con
  JOIN pg_class src ON src.oid = con.conrelid
  JOIN pg_class tgt ON tgt.oid = con.confrelid
  WHERE con.contype = 'f'
    AND tgt.relname = 'affiliate_discovery_snapshots'`;

const FK_INFORMATION_SCHEMA_SQL = `
  SELECT rc.constraint_name,
    kcu.table_name AS source_table,
    ccu.table_name AS target_table
  FROM information_schema.referential_constraints rc
  JOIN information_schema.key_column_usage kcu
    ON kcu.constraint_name = rc.constraint_name
    AND kcu.constraint_schema = rc.constraint_schema
  JOIN information_schema.constraint_column_usage ccu
    ON ccu.constraint_name = rc.unique_constraint_name
    AND ccu.constraint_schema = rc.unique_constraint_schema
  WHERE ccu.table_name = 'affiliate_discovery_snapshots'
    AND ccu.table_schema = current_schema()`;

async function tryMeasure(fn, limitation) {
  try {
    return { proven: true, ...(await fn()) };
  } catch {
    return { proven: false, limitation };
  }
}

export async function passo0Preview({ connection = db, providerOverride = null } = {}) {
  const relationRows = (await connection.query(RELATIONS_SQL)).rows;
  const relations = relationRows.map((r) => ({ table: r.table_name, totalBytes: Number(r.total_bytes) }));

  // Contagem exata só das 5 tabelas-alvo (identificadores fixos da
  // allowlist do núcleo, nunca entrada do usuário).
  const exactCounts = {};
  for (const table of PASSO0_TARGET_TABLES) {
    if (!relations.some((r) => r.table === table)) continue;
    const result = await connection.query(`SELECT count(*)::bigint AS n FROM "${table}"`);
    exactCounts[table] = Number(result.rows[0].n);
  }

  const databaseSize = await tryMeasure(
    async () => {
      const result = await connection.query(DATABASE_SIZE_SQL);
      return { bytes: Number(result.rows[0].bytes), method: 'pg_database_size(current_database())', limitation: null };
    },
    'pg_database_size inacessível pela ponte atual (radar-db-bridge bloqueou a consulta de catálogo/função); sem redeploy de Edge Function nesta frente.'
  );
  if (!databaseSize.proven) databaseSize.bytes = null;

  let foreignKeysToSnapshots = await tryMeasure(
    async () => {
      const result = await connection.query(FK_PG_CONSTRAINT_SQL);
      return {
        count: result.rows.length,
        constraints: result.rows.map((r) => ({
          constraint: r.constraint_name,
          sourceTable: r.source_table,
          targetTable: r.target_table
        })),
        method: 'pg_constraint (contype=f) + pg_class, alvo affiliate_discovery_snapshots',
        limitation: null
      };
    },
    'pg_constraint/pg_class inacessível pela ponte atual (radar-db-bridge bloqueou catálogo); sem redeploy de Edge Function nesta frente.'
  );
  if (!foreignKeysToSnapshots.proven) {
    const fallback = await tryMeasure(
      async () => {
        const result = await connection.query(FK_INFORMATION_SCHEMA_SQL);
        const seen = new Set();
        const constraints = [];
        for (const r of result.rows) {
          const key = `${r.constraint_name}|${r.source_table}`;
          if (seen.has(key)) continue;
          seen.add(key);
          constraints.push({ constraint: r.constraint_name, sourceTable: r.source_table, targetTable: r.target_table });
        }
        return {
          count: constraints.length,
          constraints,
          method: 'information_schema.referential_constraints + key_column_usage + constraint_column_usage, alvo affiliate_discovery_snapshots',
          limitation: null
        };
      },
      'FKs não provadas: pg_constraint e information_schema de FKs inacessíveis pela ponte atual (radar-db-bridge bloqueou catálogo); sem redeploy de Edge Function nesta frente.'
    );
    foreignKeysToSnapshots = fallback;
  }
  if (!foreignKeysToSnapshots.proven) {
    foreignKeysToSnapshots.count = null;
    foreignKeysToSnapshots.constraints = null;
  }

  const provider = (providerOverride || (await getDbProvider())) === 'SUPABASE' ? 'SUPABASE' : 'HATCHABLE';
  return buildPasso0Preview({
    provider,
    relations,
    exactCounts,
    databaseSize,
    foreignKeysToSnapshots
  });
}
