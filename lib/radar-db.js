import { config, db as hatchableDb } from 'hatchable';
import { db as supabaseDb } from 'lib/supabase-db.js';
import { decideDbProvider } from 'lib/db-provider-core.js';

let cachedDecision = { provider: 'HATCHABLE', reason: 'fonte_unica_hatchable' };
let lastSuccessfulDecision = null;
let cachedUntil = 0;
let decisionPromise = null;

async function decide() {
  if (Date.now() < cachedUntil) return cachedDecision;
  if (!decisionPromise) {
    decisionPromise = (async () => {
      try {
        const [enabled, cutoverApproved, routingComplete] = await Promise.all([
          config.get('supabase_db_enabled'),
          config.get('supabase_cutover_approved'),
          config.get('supabase_routing_complete')
        ]);
        cachedDecision = decideDbProvider({
          supabase_db_enabled: enabled,
          supabase_cutover_approved: cutoverApproved,
          supabase_routing_complete: routingComplete
        });
        lastSuccessfulDecision = cachedDecision;
      } catch {
        // Leitura das flags falhou (ex.: segredo requerido ausente no
        // SDK faz config.get lancar). Com o roteamento completo, toda
        // query passa por aqui: lancar derrubaria o banco inteiro por
        // um problema de config. Mantem a ultima decisao conhecida —
        // antes de qualquer leitura bem-sucedida, Hatchable (fonte
        // unica). Nunca inventa um corte nem desfaz um corte ja lido
        // por falha de leitura (sem split-brain nos dois sentidos).
        cachedDecision = lastSuccessfulDecision
          ? { ...lastSuccessfulDecision, reason: `${lastSuccessfulDecision.reason}_config_indisponivel` }
          : { provider: 'HATCHABLE', reason: 'config_indisponivel_fonte_unica' };
      }
      cachedUntil = Date.now() + 5000;
      return cachedDecision;
    })();
  }
  try { return await decisionPromise; }
  finally { decisionPromise = null; }
}

export async function getDbProvider() {
  return (await decide()).provider;
}

export async function getDbProviderDecision() {
  return decide();
}

// Fonte unica de escrita: Hatchable, ate o corte aprovado com roteamento
// completo (ver lib/db-provider-core.js). Ligar so supabase_db_enabled
// NAO move escrita nenhuma — protecao contra split-brain (Fase B).
export const db = Object.freeze({
  async query(sql, params = []) {
    if ((await decide()).provider === 'SUPABASE') return supabaseDb.query(sql, params);
    return hatchableDb.query(sql, params);
  },
  async transaction(operations = []) {
    if ((await decide()).provider === 'SUPABASE') return supabaseDb.transaction(operations);
    return hatchableDb.transaction(operations);
  }
});
