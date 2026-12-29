// Compactação do Supabase — núcleo puro do apply (autorizado por
// Emerson em 2026-12-29 19:14, "Sim" a compactar agora começando pela
// tabela vazia, com reconfirmação do Passo 0 e backup do dia antes).
//
// Allowlist FECHADA: só os 4 comandos abaixo, um por chamada, sem
// CASCADE, sem entrada livre de SQL/tabela. offer_price_history fica
// FORA: ganho provado 0 no preview de manutenção de 2026-12-29
// (deadRowsEst 0, gainRangeBytes [0,0]) — lock sem ganho não vale.
// Flag desligada por padrão no código final; ligada só durante a
// execução autorizada de 2026-12-29 e desligada de novo ao final
// (push + deploy nos dois lados). Sem redeploy de Edge Function, sem
// segredo novo/estacionado, nada religado/enviado.

export const COMPACTACAO_APPLY_ENABLED = false;
export const COMPACTACAO_CONFIRMACAO = 'COMPACTAR-2026-12-29';

// Contagens exatas do inventário/Passo 0 de 2026-12-29 (backup externo
// verificado do dia: 60 tabelas, 51.741 linhas). Qualquer divergência
// antes do comando = parar sem executar.
export const COMPACTACAO_EXPECTED_ROWS = {
  affiliate_discovery_items: 4967,
  affiliate_discovery_snapshots: 0,
  offers: 11689,
  publications: 16640,
  offer_price_history: 14236
};

export const COMPACTACAO_STEPS = {
  'snapshots-truncate': {
    table: 'affiliate_discovery_snapshots',
    sql: 'TRUNCATE TABLE "affiliate_discovery_snapshots"',
    requiresForeignKeysZero: true
  },
  'items-vacuum-full': {
    table: 'affiliate_discovery_items',
    sql: 'VACUUM (FULL, ANALYZE) "affiliate_discovery_items"',
    requiresForeignKeysZero: false
  },
  'publications-vacuum-full': {
    table: 'publications',
    sql: 'VACUUM (FULL, ANALYZE) "publications"',
    requiresForeignKeysZero: false
  },
  'offers-vacuum-full': {
    table: 'offers',
    sql: 'VACUUM (FULL, ANALYZE) "offers"',
    requiresForeignKeysZero: false
  }
};

export function validateApplyRequest(body, enabled = COMPACTACAO_APPLY_ENABLED) {
  if (!enabled) return { ok: false, error: 'COMPACTACAO_APPLY_DISABLED' };
  if (!body || typeof body !== 'object') return { ok: false, error: 'COMPACTACAO_BODY_INVALID' };
  const step = COMPACTACAO_STEPS[body.step];
  if (!step) return { ok: false, error: 'COMPACTACAO_STEP_NOT_ALLOWED' };
  if (body.confirmacao !== COMPACTACAO_CONFIRMACAO) {
    return { ok: false, error: 'COMPACTACAO_CONFIRMACAO_INVALID' };
  }
  return { ok: true, stepKey: body.step, step };
}

// Portões duros medidos imediatamente antes do comando, a partir do
// Passo 0 somente leitura: provedor SUPABASE, contagens exatas das 5
// tabelas-alvo iguais ao inventário e, no TRUNCATE, FKs para
// snapshots provadas em 0 (não provado nunca vira 0).
export function checkApplyGates(preview, stepKey) {
  const step = COMPACTACAO_STEPS[stepKey];
  const failures = [];
  if (!step) return { ok: false, failures: ['STEP_NOT_ALLOWED'] };
  if (!preview || preview.provider !== 'SUPABASE') failures.push('PROVIDER_NOT_SUPABASE');
  const counts = {};
  for (const entry of preview?.targetTables || []) counts[entry.table] = entry.exactRows;
  for (const [table, expected] of Object.entries(COMPACTACAO_EXPECTED_ROWS)) {
    if (counts[table] !== expected) failures.push(`ROWS_DIVERGE:${table}`);
  }
  if (step.requiresForeignKeysZero) {
    const fk = preview?.foreignKeysToSnapshots;
    if (!fk || fk.proven !== true || fk.count !== 0) failures.push('FOREIGN_KEYS_NOT_PROVEN_ZERO');
  }
  return { ok: failures.length === 0, failures, counts };
}

export function summarizePreview(preview, table) {
  const target = (preview?.targetTables || []).find((entry) => entry.table === table) || null;
  const counts = {};
  for (const entry of preview?.targetTables || []) counts[entry.table] = entry.exactRows;
  return {
    measuredAt: preview?.measuredAt || null,
    verdict: preview?.verdict || null,
    databaseBytes: preview?.databaseSize?.bytes ?? null,
    relationsSumBytes: preview?.relations?.sumBytes ?? null,
    tables: preview?.relations?.tables ?? null,
    counts,
    foreignKeysToSnapshots: preview?.foreignKeysToSnapshots?.count ?? null,
    target: target ? { table: target.table, exactRows: target.exactRows, totalBytes: target.totalBytes } : null
  };
}
