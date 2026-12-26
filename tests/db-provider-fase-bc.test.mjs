import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { decideDbProvider, isTrueFlag } from '../lib/db-provider-core.js';

test('fonte unica: sem flags, Hatchable', () => {
  assert.equal(decideDbProvider({}).provider, 'HATCHABLE');
  assert.equal(decideDbProvider().provider, 'HATCHABLE');
});

test('ligar so supabase_db_enabled NAO move escrita (anti split-brain)', () => {
  const d = decideDbProvider({ supabase_db_enabled: true });
  assert.equal(d.provider, 'HATCHABLE');
  assert.deepEqual(d.missing, ['supabase_cutover_approved', 'supabase_routing_complete']);
});

test('duas de tres chaves tambem nao cortam', () => {
  assert.equal(decideDbProvider({ supabase_db_enabled: 'true', supabase_cutover_approved: true }).provider, 'HATCHABLE');
  assert.equal(decideDbProvider({ supabase_db_enabled: true, supabase_routing_complete: 'TRUE' }).provider, 'HATCHABLE');
  assert.equal(decideDbProvider({ supabase_cutover_approved: true, supabase_routing_complete: true }).provider, 'HATCHABLE');
});

test('tres chaves explicitas cortam para Supabase', () => {
  const d = decideDbProvider({ supabase_db_enabled: true, supabase_cutover_approved: 'true', supabase_routing_complete: true });
  assert.equal(d.provider, 'SUPABASE');
});

test('valores vagos nao ligam nada', () => {
  for (const v of ['1', 'yes', 'sim', 1, {}, []]) assert.equal(isTrueFlag(v), false, String(v));
  assert.equal(isTrueFlag(' true '), true);
});

test('hatchable.toml: tres chaves padrao false e crons ativos so snapshot+expiracao', () => {
  const toml = readFileSync(new URL('../hatchable.toml', import.meta.url), 'utf8');
  for (const name of ['supabase_db_enabled', 'supabase_cutover_approved', 'supabase_routing_complete']) {
    const block = toml.split(`name = "${name}"`)[1].split('[[config]]')[0];
    assert.match(block, /default = false/, name);
  }
  const activeCrons = [...toml.matchAll(/^\[\[cron\]\]\npath = "([^"]+)"/gm)].map(m => m[1]);
  assert.deepEqual(activeCrons.sort(), ['/api/jobs/offer-expiry-48h', '/api/jobs/price-history-snapshot']);
});

test('guarda de roteamento: producao so acessa db pelo adaptador lib/radar-db.js', () => {
  // Frente A da migracao (2026-12-26): roteamento completo. Todo arquivo
  // de producao importa `db` de lib/radar-db.js, que decide o provedor
  // pelas tres flags. Importar `db` direto de 'hatchable' (estatico,
  // dinamico ou namespace) fora das excecoes nomeadas quebra o corte:
  // esse arquivo ficaria no Hatchable apos o cutover (split-brain).
  // Excecoes legitimas, cada uma com o motivo — nao adicionar sem
  // justificar aqui:
  const EXCEPTIONS = {
    // O proprio adaptador: e ele quem decide o provedor.
    'lib/radar-db.js': 'adaptador',
    // Migracao/reconciliacao: sourceDb e a FONTE (Hatchable) e o destino
    // e a ponte Supabase. Rotear a fonte pelo adaptador faria, apos o
    // corte, a migracao ler do Supabase para o Supabase.
    'api/admin/supabase-migration.js': 'fonte da migracao'
  };
  const root = new URL('..', import.meta.url).pathname;
  const files = ['server.js'];
  const walk = dir => {
    for (const e of readdirSync(join(root, dir))) {
      const rel = `${dir}/${e}`;
      if (statSync(join(root, rel)).isDirectory()) {
        // lib/documentation e arquivo historico (.txt/.md/.json), nao codigo.
        if (e !== 'documentation') walk(rel);
      } else if (/\.(js|mjs)$/.test(e)) files.push(rel);
    }
  };
  for (const dir of ['api', 'lib', 'pages', 'workers', 'server', 'scripts', 'public']) walk(dir);

  const direct = [];
  let adapter = 0;
  for (const rel of files) {
    const t = readFileSync(join(root, rel), 'utf8');
    const named = [...t.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"](?:hatchable|(?:\.\.\/|\.\/)+hatchable\/index\.js)['"]/g)];
    const dynamic = [...t.matchAll(/\{([^}]+)\}\s*=\s*await\s+import\(\s*['"](?:hatchable|(?:\.\.\/|\.\/)+hatchable\/index\.js)['"]\s*\)/g)];
    const namespace = /import\s*\*\s*as\s+\w+\s+from\s*['"](?:hatchable|(?:\.\.\/|\.\/)+hatchable\/index\.js)['"]/.test(t);
    const importsDb = [...named, ...dynamic].some(m =>
      m[1].split(',').some(s => /^\s*db(\s+as\s+\w+)?\s*$/.test(s)));
    if (importsDb || namespace) direct.push(rel);
    if (/from\s*['"](?:lib\/|\.\/lib\/)radar-db\.js['"]/.test(t)) adapter++;
  }
  // Igualdade exata: excecao que nao importa mais db direto tambem falha
  // (lista nao apodrece), e import direto novo fora da lista falha.
  assert.deepEqual(direct.sort(), Object.keys(EXCEPTIONS).sort(),
    `db direto de hatchable fora das excecoes nomeadas: ${direct.join(', ')}`);
  assert.ok(adapter >= 138, `arquivos pelo adaptador=${adapter}`);
});

test('adaptador: config.get lancando nao derruba o banco (fallback fonte unica)', async () => {
  // Com o roteamento completo toda query passa pela leitura das flags.
  // Se config.get lancar (segredo requerido ausente no SDK), a decisao
  // cai para a ultima conhecida — sem leitura bem-sucedida, Hatchable —
  // em vez de lancar e derrubar todas as rotas.
  const { config } = await import('../hatchable/index.js');
  const { getDbProviderDecision } = await import('../lib/radar-db.js');
  const old = config.get;
  config.get = async () => { throw Error('Configuration value required but not set'); };
  try {
    const decision = await getDbProviderDecision();
    assert.equal(decision.provider, 'HATCHABLE');
  } finally { config.get = old; }
});

test('migration 072 so remove indices duplicados, sem tabela nova nem DELETE', () => {
  const sql = readFileSync(new URL('../migrations/072_drop_duplicate_indexes.sql', import.meta.url), 'utf8');
  assert.equal((sql.match(/DROP INDEX IF EXISTS/g) || []).length, 7);
  assert.doesNotMatch(sql, /CREATE TABLE|DELETE FROM|DROP TABLE/i);
});

test('api/data: listas do dashboard todas com LIMIT defensivo', () => {
  const src = readFileSync(new URL('../api/data.js', import.meta.url), 'utf8');
  const all = src.split('async function all(a)')[1].split('const offers=')[0];
  const queries = [...all.matchAll(/db\.query\(/g)].length;
  const limited = [...all.matchAll(/LIMIT \d+/g)].length;
  // 11 consultas; lead_events e agregacao 30d agrupada e account_settings
  // e 1 linha por conta — as outras 9 tem LIMIT.
  assert.equal(queries, 11);
  assert.ok(limited >= 9, `limited=${limited}`);
});
