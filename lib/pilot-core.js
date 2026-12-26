// Modo piloto seguro (Frente A da correção de bloqueios, 2026-12-26;
// autorização de Emerson: "Corrige os bloqueios antes de religar").
//
// Bloqueio nº 1 da auditoria do portal: ao enfileirar, o autopilot armava o
// entregador Telegram em max(now+1s, next_turn_at); com next_turn_at vencido
// desde 2026-12-03, religar o autopilot disparava ~14 mensagens reais em
// ~1 segundo, sem forma de testar a fila sem publicar.
//
// Este núcleo é puro (sem Hatchable) para ser testável. Padrão seguro:
// modo "pilot" — teto pequeno por turno e por destino/dia, espaçamento
// mínimo antes da primeira rodada e entre mensagens. "dry-run" não
// enfileira, não arma e não entrega (só prévia). "live" só com configuração
// explícita do proprietário (radar_pilot_mode=live), restaurando o ritmo
// anterior (batch_size do escalonador + freio de profundidade existente).
// Nenhum modo altera preço oficial ≤24h, expiração de 48h ou o modelo
// automático de seleção; o piloto limita ritmo de entrega, não elegibilidade.

export const PILOT_MODE_CONFIG = 'radar_pilot_mode';
export const PILOT_MAX_PER_TURN_CONFIG = 'radar_pilot_max_per_turn';
export const PILOT_MAX_PER_DESTINATION_DAY_CONFIG = 'radar_pilot_max_per_destination_day';
export const PILOT_MIN_ARM_DELAY_MINUTES_CONFIG = 'radar_pilot_min_arm_delay_minutes';
export const PILOT_MESSAGE_SPACING_SECONDS_CONFIG = 'radar_pilot_message_spacing_seconds';

export const PILOT_MODES = ['dry-run', 'pilot', 'live'];

export const DEFAULT_PILOT = Object.freeze({
  mode: 'pilot',
  // Primeira rodada observável: no máximo 2 entregas por turno no total…
  maxPerTurn: 2,
  // …e no máximo 2 por destino por dia (America/Sao_Paulo) no piloto.
  maxPerDestinationDay: 2,
  // Armar o entregador nunca é imediato no piloto: janela de observação
  // entre enfileirar e a primeira entrega, mesmo com next_turn_at vencido.
  minArmDelayMinutes: 15,
  // Espaçamento entre mensagens do mesmo turno (antes: 3,1s fixos).
  messageSpacingSeconds: 10,
});

const clampInt = (value, fallback, min, max) => {
  const n = Math.floor(Number(String(value ?? '').trim().replace(',', '.')));
  if (!Number.isFinite(n) || n < min) return fallback;
  return Math.min(max, n);
};

export function parsePilotConfig(raw = {}) {
  const modeRaw = String(raw.mode ?? '').trim().toLowerCase().replace(/_/g, '-');
  const mode = PILOT_MODES.includes(modeRaw) ? modeRaw : DEFAULT_PILOT.mode;
  return {
    mode,
    maxPerTurn: clampInt(raw.maxPerTurn, DEFAULT_PILOT.maxPerTurn, 1, 100),
    maxPerDestinationDay: clampInt(raw.maxPerDestinationDay, DEFAULT_PILOT.maxPerDestinationDay, 1, 1000),
    minArmDelayMinutes: clampInt(raw.minArmDelayMinutes, DEFAULT_PILOT.minArmDelayMinutes, 1, 1440),
    messageSpacingSeconds: clampInt(raw.messageSpacingSeconds, DEFAULT_PILOT.messageSpacingSeconds, 1, 3600),
  };
}

export const isDryRun = (pilot) => parsePilotConfig(pilot).mode === 'dry-run';
export const isPilot = (pilot) => parsePilotConfig(pilot).mode === 'pilot';

// Quando armar o entregador depois de enfileirar. Nunca no passado nem em
// ~1s fora do modo live: no piloto, o armamento respeita o maior entre
// next_turn_at e agora+espaçamento mínimo; em dry-run, não arma.
export function planPilotArm({ now = new Date(), nextTurnAt = null, pilot = DEFAULT_PILOT } = {}) {
  const config = parsePilotConfig(pilot);
  const nowMs = new Date(now).getTime();
  if (config.mode === 'dry-run') {
    return { arm: false, armAt: null, mode: config.mode, reason: 'PILOT_DRY_RUN_NO_ARM' };
  }
  const nextMs = nextTurnAt ? new Date(nextTurnAt).getTime() : NaN;
  if (config.mode === 'live') {
    // Comportamento anterior, só com opt-in explícito.
    const armAt = Number.isFinite(nextMs) ? Math.max(nowMs + 1000, nextMs) : null;
    return { arm: armAt !== null, armAt: armAt ? new Date(armAt) : null, mode: config.mode, reason: armAt ? 'LIVE_NEXT_TURN' : 'NO_NEXT_TURN' };
  }
  const floor = nowMs + config.minArmDelayMinutes * 60000;
  const armAt = Number.isFinite(nextMs) ? Math.max(floor, nextMs) : floor;
  return {
    arm: true,
    armAt: new Date(armAt),
    mode: config.mode,
    reason: Number.isFinite(nextMs) && nextMs <= nowMs ? 'PILOT_STALE_NEXT_TURN_SPACED' : 'PILOT_MIN_ARM_DELAY',
    minArmDelayMinutes: config.minArmDelayMinutes,
  };
}

// Teto efetivo do turno de entrega: batch_size configurado, limitado pelo
// piloto. Em dry-run, zero entregas (prévia apenas).
export function pilotTurnLimit(batchSize, pilot = DEFAULT_PILOT) {
  const config = parsePilotConfig(pilot);
  const batch = Math.max(1, Math.min(100, Math.floor(Number(batchSize) || 20)));
  if (config.mode === 'dry-run') return 0;
  if (config.mode === 'live') return batch;
  return Math.min(batch, config.maxPerTurn);
}

// Quantas entregas a primeira rodada agenda dentro de uma janela curta.
// Com next_turn_at vencido e fila cheia, o piloto agenda 0 em 1s (armamento
// espaçado) e no máximo maxPerTurn no turno — nunca a rajada de ~14.
export function planFirstRound({ now = new Date(), nextTurnAt = null, queued = 0, batchSize = 14, pilot = DEFAULT_PILOT } = {}) {
  const config = parsePilotConfig(pilot);
  const arm = planPilotArm({ now, nextTurnAt, pilot: config });
  const limit = pilotTurnLimit(batchSize, config);
  const deliveriesThisTurn = Math.min(Math.max(0, Math.floor(Number(queued) || 0)), limit);
  const armDelayMs = arm.armAt ? arm.armAt.getTime() - new Date(now).getTime() : null;
  return {
    mode: config.mode,
    armAt: arm.armAt,
    armDelayMs,
    deliveriesWithinOneSecond: armDelayMs !== null && armDelayMs <= 1000 ? deliveriesThisTurn : 0,
    deliveriesThisTurn,
    maxPerDestinationDay: config.mode === 'pilot' ? config.maxPerDestinationDay : null,
    messageSpacingSeconds: config.mode === 'pilot' ? config.messageSpacingSeconds : 3.1,
    reason: arm.reason,
  };
}

// Filtro puro do teto por destino/dia (mesma semântica do SQL em
// api/jobs/telegram.js): destino que já atingiu o teto hoje sai do turno.
export function filterByDestinationDayCap(rows = [], deliveredTodayByGroup = {}, pilot = DEFAULT_PILOT) {
  const config = parsePilotConfig(pilot);
  if (config.mode !== 'pilot') return [...rows];
  const counts = new Map(Object.entries(deliveredTodayByGroup).map(([k, v]) => [k, Math.max(0, Math.floor(Number(v) || 0))]));
  const accepted = [];
  for (const row of rows) {
    const groupId = row.group_id ?? row.groupId;
    const delivered = counts.get(groupId) || 0;
    if (delivered >= config.maxPerDestinationDay) continue;
    counts.set(groupId, delivered + 1);
    accepted.push(row);
  }
  return accepted;
}
