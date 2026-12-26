// Decisao de provedor de banco (Fase B, 2026-12-26) — nucleo puro, sem I/O.
//
// FONTE UNICA DE ESCRITA HOJE: banco do Hatchable.
// 136 arquivos de api/+lib/ importam `db` direto de 'hatchable' e so 2
// usam o adaptador lib/radar-db.js (medido em 2026-12-26). Ligar apenas
// `supabase_db_enabled` moveria essas 2 rotas para o Supabase e deixaria
// o resto no Hatchable: split-brain com rollback impossivel sem
// reconciliacao manual.
//
// Por isso o adaptador so usa Supabase com TRES chaves explicitas, todas
// padrao false em hatchable.toml:
//   supabase_db_enabled            — intencao de usar Supabase
//   supabase_cutover_approved      — Emerson aprovou o corte apos
//                                    reconciliacao + RLS + backup dos
//                                    dois lados (docs/BANCO-SUPABASE-CORTE-2026-12-26.md)
//   supabase_routing_complete      — roteamento completo: nenhum arquivo
//                                    de producao importa db direto do
//                                    Hatchable (teste-guarda verde)
// Qualquer chave ausente/false => Hatchable. Sem fallback silencioso:
// se as tres estiverem true e a ponte falhar, o erro sobe (nao escreve
// no outro banco escondido).
export function isTrueFlag(value) {
  return value === true || String(value ?? '').trim().toLowerCase() === 'true';
}

export function decideDbProvider(flags = {}) {
  const enabled = isTrueFlag(flags.supabase_db_enabled);
  const cutoverApproved = isTrueFlag(flags.supabase_cutover_approved);
  const routingComplete = isTrueFlag(flags.supabase_routing_complete);
  if (enabled && cutoverApproved && routingComplete) {
    return { provider: 'SUPABASE', reason: 'cutover_aprovado_e_roteamento_completo' };
  }
  const missing = [];
  if (!enabled) missing.push('supabase_db_enabled');
  if (!cutoverApproved) missing.push('supabase_cutover_approved');
  if (!routingComplete) missing.push('supabase_routing_complete');
  return { provider: 'HATCHABLE', reason: 'fonte_unica_hatchable', missing };
}
