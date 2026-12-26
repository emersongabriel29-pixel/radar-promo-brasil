// Teto de gasto/uso de IA paga (regra R$ 0 do Emerson).
//
// Padrão seguro: sem teto configurado (ou teto inválido/<= 0), NENHUMA chamada
// a provedor pago/externo de IA é feita. Só libera quando Emerson configura
// explicitamente `radar_ai_daily_paid_call_cap` > 0 (chamadas pagas por dia,
// somando todos os provedores). `radar_ai_daily_token_cap` > 0 adiciona um
// segundo teto diário de tokens estimados (texto); 0 = sem teto de tokens.
//
// O teto é em chamadas/tokens, não em R$, porque o ledger atual
// (radar_gemini_usage) não registra custo monetário por chamada e o preço
// varia por provedor/modelo. A reserva é feita ANTES da chamada e conta a
// tentativa (conservador: chamada que falha no provedor pode ter custado).
// Se o contador persistente estiver indisponível, falha fechado: bloqueia.
export const AI_BUDGET_BLOCKED = 'AI_BUDGET_BLOCKED';
export const AI_BUDGET_UNAVAILABLE = 'AI_BUDGET_UNAVAILABLE';
export const AI_CALL_CAP_CONFIG = 'radar_ai_daily_paid_call_cap';
export const AI_TOKEN_CAP_CONFIG = 'radar_ai_daily_token_cap';

const clean = (value, max = 80) => String(value ?? '').trim().slice(0, max);

// Qualquer valor ausente, inválido, negativo ou fracionário vira 0 (bloqueado).
export function parseAiCap(value) {
  const n = Number(String(value ?? '').trim().replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

export function isAiBudgetBlocked(error) {
  return error?.code === AI_BUDGET_BLOCKED || error?.code === AI_BUDGET_UNAVAILABLE;
}

export function aiBudgetError(reason) {
  const message = reason === 'unavailable'
    ? 'Contador do teto de IA indisponível; chamada paga bloqueada por segurança (regra R$ 0). Nenhuma chamada externa foi feita.'
    : 'Teto diário de IA paga não liberado ou já atingido (regra R$ 0). Nenhuma chamada externa foi feita; libere um teto maior que zero para usar IA paga.';
  return Object.assign(new Error(message), {
    code: reason === 'unavailable' ? AI_BUDGET_UNAVAILABLE : AI_BUDGET_BLOCKED,
    status: 429,
    reason,
  });
}

// Estimativa grosseira e conservadora de tokens de uma chamada de texto.
export function estimateTextTokens({ textChars = 0, maxOutputTokens = 0, imageParts = 0 } = {}) {
  const input = Math.ceil(Math.max(0, Number(textChars) || 0) / 4);
  const output = Math.max(0, Math.floor(Number(maxOutputTokens) || 0));
  const images = Math.max(0, Math.floor(Number(imageParts) || 0)) * 1024;
  return input + output + images;
}

// Contador no ledger existente radar_gemini_usage (purpose AI_BUDGET_RESERVE /
// AI_BUDGET_BLOCKED): o plano Free do Hatchable limita 50 tabelas/projeto e o
// projeto já tem 68, então a migration 070 não pode criar tabela nova.
// pg_advisory_xact_lock serializa reservas concorrentes na mesma transação.
const RESERVE_SQL = `WITH lock AS (SELECT pg_advisory_xact_lock(727001)),
today AS (
  SELECT count(*)::bigint AS calls, coalesce(sum(total_tokens), 0)::bigint AS tokens
  FROM radar_gemini_usage, lock
  WHERE purpose = 'AI_BUDGET_RESERVE'
    AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date = (now() AT TIME ZONE 'America/Sao_Paulo')::date
)
INSERT INTO radar_gemini_usage (id, request_id, step, purpose, model, status, total_tokens)
SELECT 'ai-budget-' || md5(random()::text || clock_timestamp()::text),
       $5::text, 0, 'AI_BUDGET_RESERVE', $4::text, 'RESERVED', $1::bigint
FROM today
WHERE $2::bigint >= 1
  AND today.calls < $2::bigint
  AND ($3::bigint = 0 OR today.tokens + $1::bigint <= $3::bigint)
RETURNING (SELECT calls + 1 FROM today) AS calls,
          (SELECT tokens + $1::bigint FROM today) AS "reservedTokens"`;

const BLOCKED_SQL = `INSERT INTO radar_gemini_usage (id, request_id, step, purpose, model, status, total_tokens)
  VALUES ('ai-budget-' || md5(random()::text || clock_timestamp()::text),
          $3::text, 0, 'AI_BUDGET_BLOCKED', $1::text, $2::text, 0)`;

export function createAiBudget({ configGet, query, log = console } = {}) {
  if (typeof configGet !== 'function' || typeof query !== 'function') {
    throw new Error('createAiBudget exige configGet e query.');
  }

  async function getCaps() {
    const [callCap, tokenCap] = await Promise.all([
      configGet(AI_CALL_CAP_CONFIG),
      configGet(AI_TOKEN_CAP_CONFIG),
    ]);
    return { callCap: parseAiCap(callCap), tokenCap: parseAiCap(tokenCap) };
  }

  async function recordBlocked(provider, purpose, reason, caps) {
    // Registro de uso sem segredo e sem prompt: só provedor/finalidade/tetos.
    try {
      log.warn('ai-budget-blocked', JSON.stringify({ provider, purpose, reason, callCap: caps.callCap, tokenCap: caps.tokenCap }));
    } catch {}
    try { await query(BLOCKED_SQL, [provider, reason, purpose]); } catch {}
  }

  // Reserva 1 chamada paga do dia ou lança AI_BUDGET_BLOCKED/UNAVAILABLE.
  async function reservePaidAiCall({ provider = 'unknown', purpose = 'unspecified', estimatedTokens = 0 } = {}) {
    const safeProvider = clean(provider, 40) || 'unknown';
    const safePurpose = clean(purpose, 80) || 'unspecified';
    const tokens = Math.max(0, Math.floor(Number(estimatedTokens) || 0));
    let caps;
    try {
      caps = await getCaps();
    } catch {
      caps = { callCap: 0, tokenCap: 0 };
      await recordBlocked(safeProvider, safePurpose, 'unavailable', caps);
      throw aiBudgetError('unavailable');
    }
    if (caps.callCap <= 0) {
      await recordBlocked(safeProvider, safePurpose, 'cap_not_configured', caps);
      throw aiBudgetError('cap_not_configured');
    }
    let row;
    try {
      row = (await query(RESERVE_SQL, [tokens, caps.callCap, caps.tokenCap, safeProvider, safePurpose])).rows[0];
    } catch {
      await recordBlocked(safeProvider, safePurpose, 'unavailable', caps);
      throw aiBudgetError('unavailable');
    }
    if (!row) {
      await recordBlocked(safeProvider, safePurpose, 'cap_reached', caps);
      throw aiBudgetError('cap_reached');
    }
    return {
      provider: safeProvider,
      purpose: safePurpose,
      callsToday: Number(row.calls) || 0,
      reservedTokensToday: Number(row.reservedTokens) || 0,
      callCap: caps.callCap,
      tokenCap: caps.tokenCap,
    };
  }

  return { getCaps, reservePaidAiCall };
}
