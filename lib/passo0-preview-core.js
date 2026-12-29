// Passo 0 somente leitura — núcleo puro (aprovado por Emerson em
// 2026-12-29, opção 3 do Chopper: rota admin só-leitura de Passo 0 com
// FKs e tamanho do banco). Confere os critérios duros antes de qualquer
// compactação: snapshots vazia, contagens exatas das 5 tabelas-alvo,
// FKs apontando para affiliate_discovery_snapshots e soma das relações
// perto do inventário. NÃO existe modo apply: nada aqui executa DDL,
// TRUNCATE, VACUUM ou qualquer escrita; compactar é decisão separada.
// A medição (consultas SELECT) vive em lib/passo0-preview.js.
//
// Honestidade do não provado: se a ponte atual bloquear catálogo
// (pg_constraint/information_schema de FKs) ou pg_database_size, o
// campo volta proven:false com count/bytes null — nunca 0 inventado —
// e o veredito é PASSA_NO_PROVADO_PARA_NO_NAO_PROVADO nomeando o que
// falta. Soma das relações (pg_total_relation_size) NÃO é
// pg_database_size: são números distintos, rotulados como tal.

export const PASSO0_TARGET_TABLES = [
  'affiliate_discovery_items',
  'affiliate_discovery_snapshots',
  'offers',
  'publications',
  'offer_price_history'
];

// Inventário herdado de 2026-12-29 (backup do dia + preview de
// manutenção ao vivo em v738/476f50f): critérios duros do Passo 0.
export const PASSO0_EXPECTED = {
  exactRows: {
    affiliate_discovery_items: 4967,
    affiliate_discovery_snapshots: 0,
    offers: 11689,
    publications: 16640,
    offer_price_history: 14236
  },
  totalBytes: {
    affiliate_discovery_items: 262119424,
    affiliate_discovery_snapshots: 40034304,
    offers: 34103296,
    publications: 31637504,
    offer_price_history: 9904128
  },
  tables: 68,
  relationsSumBytes: 385892352
};

// "Perto" do inventário: tolerância de 1 MiB na soma das relações
// (atividade mínima de logs/retenção move páginas de 8 KiB). A
// divergência exata em bytes é sempre nomeada, dentro ou fora dela.
export const PASSO0_RELATIONS_SUM_TOLERANCE_BYTES = 1024 * 1024;

const num = (value) => {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const round1 = (n) => Math.round(n * 10) / 10;
const mib = (bytes) => (bytes === null ? null : round1(bytes / 1048576));

// measurement: {
//   provider, measuredAt,
//   relations: [{ table, totalBytes }] (todas, schema corrente),
//   exactCounts: { tabela: linhas },
//   databaseSize: { proven, bytes, method, limitation },
//   foreignKeysToSnapshots: { proven, count, constraints, method, limitation }
// }
export function buildPasso0Preview(measurement, expected = PASSO0_EXPECTED) {
  const relations = (measurement.relations || [])
    .map((r) => ({ table: r.table, totalBytes: num(r.totalBytes) ?? 0, megabytes: mib(num(r.totalBytes) ?? 0) }))
    .sort((a, b) => b.totalBytes - a.totalBytes);
  const relationsSumBytes = relations.reduce((acc, r) => acc + r.totalBytes, 0);
  const exactCounts = measurement.exactCounts || {};
  const databaseSize = measurement.databaseSize || { proven: false, bytes: null };
  const fks = measurement.foreignKeysToSnapshots || { proven: false, count: null, constraints: null };

  const targetTables = PASSO0_TARGET_TABLES.map((table) => {
    const relation = relations.find((r) => r.table === table) || null;
    const rows = num(exactCounts[table]);
    const expectedRows = expected.exactRows[table];
    const expectedBytes = expected.totalBytes[table];
    return {
      table,
      exactRows: rows,
      expectedRows,
      rowsMatch: rows === null ? null : rows === expectedRows,
      rowsDivergence: rows === null ? null : rows - expectedRows,
      totalBytes: relation ? relation.totalBytes : null,
      megabytes: relation ? relation.megabytes : null,
      expectedBytes,
      bytesDivergence: relation ? relation.totalBytes - expectedBytes : null
    };
  });

  const snapshots = targetTables.find((t) => t.table === 'affiliate_discovery_snapshots');
  const countsProven = targetTables.every((t) => t.exactRows !== null);
  const countsMatch = countsProven && targetTables.every((t) => t.rowsMatch);
  const relationsSumDivergence = relationsSumBytes - expected.relationsSumBytes;
  const relationsSumNear = Math.abs(relationsSumDivergence) <= PASSO0_RELATIONS_SUM_TOLERANCE_BYTES;

  const criteria = [
    {
      key: 'snapshots_zero_rows',
      label: 'affiliate_discovery_snapshots com 0 linhas (count(*) exato)',
      status: snapshots.exactRows === null ? 'NAO_PROVADO' : snapshots.exactRows === 0 ? 'PASSA' : 'PARA',
      measured: snapshots.exactRows,
      expected: 0
    },
    {
      key: 'exact_counts_match',
      label: 'Contagens exatas das 5 tabelas-alvo iguais ao inventário',
      status: !countsProven ? 'NAO_PROVADO' : countsMatch ? 'PASSA' : 'PARA',
      measured: Object.fromEntries(targetTables.map((t) => [t.table, t.exactRows])),
      expected: { ...expected.exactRows },
      divergences: targetTables
        .filter((t) => t.rowsDivergence)
        .map((t) => ({ table: t.table, divergenceRows: t.rowsDivergence }))
    },
    {
      key: 'foreign_keys_to_snapshots_zero',
      label: 'Nenhuma FK apontando para affiliate_discovery_snapshots',
      status: !fks.proven || fks.count === null ? 'NAO_PROVADO' : fks.count === 0 ? 'PASSA' : 'PARA',
      measured: fks.proven ? fks.count : null,
      expected: 0,
      proven: Boolean(fks.proven),
      method: fks.method || null,
      limitation: fks.limitation || null
    },
    {
      key: 'tables_count',
      label: 'Total de tabelas igual ao inventário',
      status: relations.length === expected.tables ? 'PASSA' : 'PARA',
      measured: relations.length,
      expected: expected.tables
    },
    {
      key: 'relations_sum_near_inventory',
      label: 'Soma das relações (pg_total_relation_size) perto do inventário',
      status: relationsSumNear ? 'PASSA' : 'PARA',
      measured: relationsSumBytes,
      expected: expected.relationsSumBytes,
      divergenceBytes: relationsSumDivergence,
      toleranceBytes: PASSO0_RELATIONS_SUM_TOLERANCE_BYTES
    },
    {
      key: 'database_size_measured',
      label: 'Tamanho total do banco (pg_database_size) medido',
      status: databaseSize.proven && databaseSize.bytes !== null ? 'PASSA' : 'NAO_PROVADO',
      measured: databaseSize.proven ? databaseSize.bytes : null,
      expected: null,
      proven: Boolean(databaseSize.proven),
      method: databaseSize.method || null,
      limitation: databaseSize.limitation || null
    }
  ];

  const failed = criteria.filter((c) => c.status === 'PARA');
  const unproven = criteria.filter((c) => c.status === 'NAO_PROVADO');
  const verdict = failed.length > 0
    ? 'PARA'
    : unproven.length > 0
      ? 'PASSA_NO_PROVADO_PARA_NO_NAO_PROVADO'
      : 'PASSA';

  const limitations = [
    'Passo 0 somente leitura: sem DDL, sem TRUNCATE/VACUUM, sem flag de apply. Compactar exige decisão separada de Emerson.',
    'Soma das relações é pg_total_relation_size somado das tabelas do schema corrente (sem prefixo __); não é pg_database_size, que inclui catálogos e demais schemas/objetos.'
  ];
  if (!fks.proven) {
    limitations.push(
      'FKs apontando para affiliate_discovery_snapshots NÃO provadas nesta medição (catálogo inacessível pela ponte atual): count fica null, nunca 0 inventado. Confirmar no SQL Editor (pg_constraint) imediatamente antes de qualquer TRUNCATE, sem CASCADE como trava final.'
    );
  }
  if (!databaseSize.proven) {
    limitations.push(
      'Tamanho total do banco (pg_database_size) NÃO provado nesta medição (ponte atual bloqueou): bytes fica null; a soma das relações acima é o máximo provado e não substitui o total do banco.'
    );
  }

  return {
    mode: 'PASSO0_PREVIEW_READ_ONLY',
    applyAvailable: false,
    provider: measurement.provider || 'HATCHABLE',
    measuredAt: measurement.measuredAt || new Date().toISOString(),
    verdict,
    verdictDetail: {
      failed: failed.map((c) => c.key),
      unproven: unproven.map((c) => c.key)
    },
    databaseSize: {
      proven: Boolean(databaseSize.proven),
      bytes: databaseSize.proven ? num(databaseSize.bytes) : null,
      megabytes: databaseSize.proven ? mib(num(databaseSize.bytes)) : null,
      method: databaseSize.method || null,
      limitation: databaseSize.limitation || null
    },
    relations: {
      tables: relations.length,
      expectedTables: expected.tables,
      sumBytes: relationsSumBytes,
      megabytes: mib(relationsSumBytes),
      expectedSumBytes: expected.relationsSumBytes,
      divergenceBytes: relationsSumDivergence,
      toleranceBytes: PASSO0_RELATIONS_SUM_TOLERANCE_BYTES,
      method: 'pg_total_relation_size por tabela (information_schema.tables, schema corrente, sem prefixo __), somado'
    },
    largestTables: relations.slice(0, 10),
    targetTables,
    foreignKeysToSnapshots: {
      proven: Boolean(fks.proven),
      count: fks.proven ? num(fks.count) : null,
      constraints: fks.proven ? fks.constraints || [] : null,
      method: fks.method || null,
      limitation: fks.limitation || null
    },
    criteria,
    limitations,
    note: 'Somente leitura. Nada foi compactado, apagado ou religado; coleta/publicação seguem como estavam.'
  };
}
