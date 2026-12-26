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

test('inventario de roteamento: adaptador continua minoria (corte proibido)', () => {
  // Se este teste comecar a falhar porque o roteamento completou, e hora
  // de revisar a Fase B — nao de apagar o teste.
  const root = new URL('..', import.meta.url).pathname;
  let direct = 0, adapter = 0;
  const walk = dir => {
    for (const e of readdirSync(dir)) {
      const p = join(dir, e);
      if (statSync(p).isDirectory()) { if (!p.includes('documentation')) walk(p); }
      else if (e.endsWith('.js')) {
        const t = readFileSync(p, 'utf8');
        const imports = [...t.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]hatchable['"]/g)];
        if (imports.some(m => /\bdb\b/.test(m[1]))) direct++;
        if (t.includes('radar-db')) adapter++;
      }
    }
  };
  walk(join(root, 'api')); walk(join(root, 'lib'));
  assert.ok(direct > 100, `direct=${direct}`);
  assert.ok(adapter <= 5, `adapter=${adapter}`);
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
