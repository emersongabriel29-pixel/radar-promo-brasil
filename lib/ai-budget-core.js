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

const RESERVE_SQL = `INSERT INTO radar_ai_budget_usage (usage_day, calls, reserved_tokens)
  SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date, 1, $1::bigint
  WHERE $2::bigint >= 1 AND ($3::bigint = 0 OR $1::bigint <= $3::bigint)
  ON CONFLICT (usage_day) DO UPDATE SET
    calls = radar_ai_budget_usage.calls + 1,
    reserved_tokens = radar_ai_budget_usage.reserved_tokens + $1::bigint,
    updated_at = now()
  WHERE radar_ai_budget_usage.calls < $2::bigint
    AND ($3::bigint = 0 OR radar_ai_budget_usage.reserved_tokens + $1::bigint <= $3::bigint)
  RETURNING calls, reserved_tokens AS "reservedTokens"`;

const BLOCKED_SQL = `INSERT INTO radar_ai_budget_usage (usage_day, blocked_calls)
  VALUES ((now() AT TIME ZONE 'America/Sao_Paulo')::date, 1)
  ON CONFLICT (usage_day) DO UPDATE SET
    blocked_calls = radar_ai_budget_usage.blocked_calls + 1,
    updated_at = now()`;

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
    try { await query(BLOCKED_SQL, []); } catch {}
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
      row = (await query(RESERVE_SQL, [tokens, caps.callCap, caps.tokenCap])).rows[0];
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
