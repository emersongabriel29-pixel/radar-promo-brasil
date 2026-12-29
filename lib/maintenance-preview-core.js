// Preview de manutenção somente leitura — núcleo puro (frente 2, aprovado
// por Emerson em 2026-12-29, "Faça tudo"). Vigia o bloat do banco vivo:
// bytes/linhas por tabela, espaço morto estimado com método nomeado e
// candidatos a compactação com ganho esperado em faixa. NÃO existe modo
// apply: nada aqui executa DDL, VACUUM, TRUNCATE ou qualquer escrita; a
// compactação real (reescrita da tabela) é decisão separada, fora desta
// rota. A medição (consultas SELECT) vive em lib/maintenance-preview.js.
//
// Métodos de estimativa (sempre nomeados na resposta):
// - EMPTY_TABLE_BYTES: tabela com 0 linhas vivas e bytes > 0. Todo o heap
//   é espaço morto (piso da faixa) e heap+índices+TOAST é o teto.
// - PG_STAT_DEAD_TUPLE_RATIO: deadRatio = n_dead_tup/(n_live_tup+
//   n_dead_tup) do pg_stat_user_tables. Piso = deadRatio × heap (só o
//   heap, conservador); teto = deadRatio × total (supõe índices/TOAST
//   inchados na mesma proporção). É estimativa de estatística, não
//   medição página a página (pgstattuple não é usado: exigiria extensão
//   instalada no banco, fora do orçamento R$ 0 e desta frente).
// - SEM_PG_STAT: pg_stat_user_tables indisponível na consulta. Sem
//   n_dead_tup não há estimativa honesta de espaço morto para tabela com
//   linhas: deadBytesRange fica [null,null] e a limitação é nomeada.
//   Tabela vazia continua estimável por EMPTY_TABLE_BYTES (contagem
//   exata das tabelas-alvo).
//
// Ganho de cota: VACUUM comum só torna o espaço reutilizável dentro da
// tabela, não devolve bytes ao provedor. A faixa de ganho abaixo é o que
// uma reescrita/compactação poderia liberar; nada disso é executado aqui.

export const MAINTENANCE_TARGET_TABLES = [
  'affiliate_discovery_items',
  'affiliate_discovery_snapshots',
  'offers',
  'publications',
  'offer_price_history'
];

export const CANDIDATE_MIN_GAIN_BYTES = 1024 * 1024; // 1 MiB de teto de ganho
export const CANDIDATE_DEAD_RATIO = 0.2;
export const HIGH_PRIORITY_GAIN_BYTES = 10 * 1024 * 1024; // 10 MiB

const num = (value) => {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const round1 = (n) => Math.round(n * 10) / 10;

export function estimateBloat({ totalBytes, heapBytes, liveRows, deadRows }) {
  const total = num(totalBytes) ?? 0;
  const heap = num(heapBytes);
  const live = num(liveRows);
  const dead = num(deadRows);
  if (live === 0 && total > 0) {
    return {
      method: 'EMPTY_TABLE_BYTES',
      deadRatio: 1,
      deadBytesRange: [heap === null ? null : Math.min(heap, total), total]
    };
  }
  if (dead === null || live === null || live + dead <= 0) {
    return { method: 'SEM_PG_STAT', deadRatio: null, deadBytesRange: [null, null] };
  }
  const deadRatio = dead / (live + dead);
  const low = heap === null ? null : Math.round(heap * deadRatio);
  const high = Math.round(total * deadRatio);
  return {
    method: 'PG_STAT_DEAD_TUPLE_RATIO',
    deadRatio: Math.round(deadRatio * 10000) / 10000,
    deadBytesRange: [low, high]
  };
}

function tableEntry(row, exactRows) {
  const totalBytes = num(row.total_bytes) ?? 0;
  const heapBytes = num(row.heap_bytes);
  const indexBytes = num(row.index_bytes);
  const liveRowsEst = num(row.live_rows_est);
  const deadRowsEst = num(row.dead_rows_est);
  // Linhas vivas para a estimativa: contagem exata nas tabelas-alvo,
  // estimativa do pg_stat nas demais (rotulada como estimativa).
  const liveRows = exactRows ?? liveRowsEst;
  const estimate = estimateBloat({ totalBytes, heapBytes, liveRows, deadRows: deadRowsEst });
  const [gainLow, gainHigh] = estimate.deadBytesRange;
  const reasons = [];
  if (liveRows === 0 && totalBytes >= CANDIDATE_MIN_GAIN_BYTES) reasons.push('TABELA_VAZIA_COM_BYTES');
  if (estimate.deadRatio !== null && estimate.deadRatio >= CANDIDATE_DEAD_RATIO) reasons.push('DEAD_RATIO_ALTO');
  if (gainHigh !== null && gainHigh >= CANDIDATE_MIN_GAIN_BYTES) reasons.push('GANHO_ESTIMADO_RELEVANTE');
  const candidate = reasons.length > 0 && gainHigh !== null && gainHigh >= CANDIDATE_MIN_GAIN_BYTES;
  return {
    table: row.table_name,
    target: MAINTENANCE_TARGET_TABLES.includes(row.table_name),
    totalBytes,
    megabytes: round1(totalBytes / 104857.6),
    heapBytes,
    indexBytes,
    toastAndOtherBytes:
      heapBytes === null || indexBytes === null ? null : Math.max(0, totalBytes - heapBytes - indexBytes),
    exactRows: exactRows ?? null,
    liveRowsEst,
    deadRowsEst,
    bytesPerLiveRow: liveRows > 0 ? Math.round(totalBytes / liveRows) : null,
    estimateMethod: estimate.method,
    deadRatio: estimate.deadRatio,
    deadBytesRange: estimate.deadBytesRange,
    gainRangeBytes: estimate.deadBytesRange,
    candidate,
    priority: !candidate ? null
      : gainHigh >= HIGH_PRIORITY_GAIN_BYTES || (estimate.deadRatio ?? 0) >= 0.5 ? 'ALTA' : 'MEDIA',
    reasons: candidate ? reasons : [],
    lastVacuum: row.last_vacuum ?? null,
    lastAutovacuum: row.last_autovacuum ?? null,
    lastAnalyze: row.last_analyze ?? null,
    lastAutoanalyze: row.last_autoanalyze ?? null
  };
}

// rows: linhas da consulta de medição (table_name, total_bytes,
// heap_bytes, index_bytes, live_rows_est, dead_rows_est, last_*).
// exactCounts: { tabela: linhas } só das tabelas-alvo (count(*) exato).
export function buildMaintenancePreview(rows, exactCounts = {}, {
  provider = 'HATCHABLE',
  storageLimitBytes = null,
  pgStatAvailable = true,
  measuredAt = new Date().toISOString()
} = {}) {
  const tables = rows
    .map((row) => tableEntry(row, num(exactCounts[row.table_name])))
    .sort((a, b) => b.totalBytes - a.totalBytes);
  const sum = (pick) => tables.reduce((acc, t) => acc + (pick(t) ?? 0), 0);
  const totalBytes = sum((t) => t.totalBytes);
  const gainLow = sum((t) => t.gainRangeBytes[0]);
  const gainHigh = sum((t) => t.gainRangeBytes[1]);
  const candidates = tables
    .filter((t) => t.candidate)
    .sort((a, b) => (b.gainRangeBytes[1] ?? 0) - (a.gainRangeBytes[1] ?? 0));
  const percent = (bytes) => (storageLimitBytes > 0 ? round1((bytes / storageLimitBytes) * 100) : null);
  const limitations = [
    'Estimativa por estatística (pg_stat_user_tables), não medição página a página; pgstattuple não é usado.',
    'n_live_tup/n_dead_tup são estimativas do coletor de estatísticas e podem estar defasadas; linhas das 5 tabelas-alvo são count(*) exato.',
    'Faixa de ganho é o que uma reescrita/compactação poderia liberar; VACUUM comum só reutiliza o espaço dentro da tabela e não devolve bytes à cota.',
    'Preview somente leitura: sem DDL, sem VACUUM/TRUNCATE, sem flag de apply. Compactar exige decisão separada de Emerson.'
  ];
  if (!pgStatAvailable) {
    limitations.unshift(
      'pg_stat_user_tables indisponível nesta medição: espaço morto de tabela com linhas não estimado (faixa [null,null]); só tabela vazia é estimável.'
    );
  }
  return {
    mode: 'PREVIEW_READ_ONLY',
    applyAvailable: false,
    provider,
    measuredAt,
    method: {
      bytes: 'pg_total_relation_size/pg_relation_size/pg_indexes_size por tabela (information_schema.tables, schema corrente)',
      rows: 'count(*) exato nas 5 tabelas-alvo; n_live_tup estimado nas demais',
      deadSpace: pgStatAvailable
        ? 'EMPTY_TABLE_BYTES (tabela vazia) ou PG_STAT_DEAD_TUPLE_RATIO (n_dead_tup/(n_live_tup+n_dead_tup); piso no heap, teto no total)'
        : 'EMPTY_TABLE_BYTES (tabela vazia); SEM_PG_STAT nas demais',
      pgStatAvailable
    },
    totals: {
      tables: tables.length,
      totalBytes,
      megabytes: round1(totalBytes / 104857.6),
      heapBytes: sum((t) => t.heapBytes),
      indexBytes: sum((t) => t.indexBytes),
      toastAndOtherBytes: sum((t) => t.toastAndOtherBytes),
      liveRowsEst: pgStatAvailable ? sum((t) => t.liveRowsEst) : null,
      deadRowsEst: pgStatAvailable ? sum((t) => t.deadRowsEst) : null,
      exactTargetRows: MAINTENANCE_TARGET_TABLES.reduce((acc, name) => acc + (num(exactCounts[name]) ?? 0), 0),
      deadBytesRange: [gainLow, gainHigh],
      gainRangeBytes: [gainLow, gainHigh],
      storageLimitBytes: storageLimitBytes || null,
      storagePercent: percent(totalBytes),
      projectedStoragePercentRange: [percent(totalBytes - gainHigh), percent(totalBytes - gainLow)]
    },
    targetTables: MAINTENANCE_TARGET_TABLES.map(
      (name) => tables.find((t) => t.table === name) || { table: name, target: true, missing: true }
    ),
    largestTables: tables.slice(0, 10),
    candidates,
    tables,
    limitations,
    note: 'Somente leitura. Nada foi compactado, apagado ou religado; coleta/publicação seguem como estavam.'
  };
}
