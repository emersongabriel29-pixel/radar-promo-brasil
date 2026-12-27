// Registro de quem/quando pediu scheduler.now (J7, 2026-12-27).
//
// Achado da auditoria J2–J10: as chamadas manuais de scheduler.now
// (publicação manual, lote e autopilot social) furam a janela de
// observação do piloto (minArmDelayMinutes) — o job roda já, sem esperar
// o armamento espaçado do autopilot. Os tetos do piloto NÃO são furados:
// quem entrega é o job (api/jobs/telegram.js aplica pilotTurnLimit —
// padrão 2/turno — e o teto por destino/dia — padrão 2/destino/dia —
// antes de qualquer envio). O que faltava era prova: quem pediu, quando,
// de qual origem e com quais tetos vigentes no momento do pedido.
//
// Este núcleo é puro (sem Hatchable) para ser testável. O registro vai
// para o log estruturado, para activity_log (persistente, visível no
// painel) e no payload do job agendado (lib/scheduler-now.js).
import { parsePilotConfig } from './pilot-core.js';

// Origens conhecidas de scheduler.now manual e a rota que cada uma pode
// disparar. Origem desconhecida ou rota trocada falha fechado: nenhum
// scheduler.now manual novo entra sem registro definido aqui.
export const SCHEDULER_NOW_ORIGINS = Object.freeze({
  'manual-publication': '/api/jobs/telegram',
  'batch-send': '/api/jobs/telegram',
  'social-settings-activate': '/api/jobs/social',
  'social-approve-retry': '/api/jobs/social',
});

const clean = (value, max = 120) => String(value ?? '').trim().slice(0, max) || null;

export function buildSchedulerNowRecord({
  route,
  origin,
  accountId,
  memberId = null,
  groupId = null,
  offerId = null,
  batchId = null,
  socialPostId = null,
  pilot = null,
  now = new Date(),
} = {}) {
  const expectedRoute = SCHEDULER_NOW_ORIGINS[origin];
  if (!expectedRoute) throw new Error('scheduler.now sem origem registrada: ' + clean(origin, 60));
  if (route !== expectedRoute) throw new Error('scheduler.now com rota incompatível com a origem ' + origin + ': ' + clean(route, 80));
  if (!clean(accountId)) throw new Error('scheduler.now sem conta: registro de quem pediu é obrigatório.');
  const requestedAt = new Date(now);
  if (!Number.isFinite(requestedAt.getTime())) throw new Error('scheduler.now sem horário válido.');
  // Sem configuração legível, parsePilotConfig cai no padrão seguro do
  // piloto (2/turno, 2/destino/dia) — o registro mostra o que vale.
  const config = parsePilotConfig(pilot || {});
  return Object.freeze({
    event: 'scheduler.now',
    route,
    origin,
    accountId: clean(accountId),
    memberId: clean(memberId),
    groupId: clean(groupId),
    offerId: clean(offerId),
    batchId: clean(batchId),
    socialPostId: clean(socialPostId),
    requestedAt: requestedAt.toISOString(),
    // scheduler.now roda o job já: fura a janela de observação do piloto,
    // nunca os tetos — a entrega continua limitada dentro do job.
    bypassesPilotObservationWindow: config.mode === 'pilot',
    pilot: Object.freeze({
      mode: config.mode,
      maxPerTurn: config.maxPerTurn,
      maxPerDestinationDay: config.maxPerDestinationDay,
      minArmDelayMinutes: config.minArmDelayMinutes,
      messageSpacingSeconds: config.messageSpacingSeconds,
      // Os tetos 2/turno e 2/destino/dia são da entrega Telegram e são
      // aplicados no job, não neste pedido; o job social tem teto próprio
      // (max_posts_per_day) e não entrega Telegram.
      capsApplyToTelegramDelivery: route === '/api/jobs/telegram',
      capsEnforcedIn: route === '/api/jobs/telegram'
        ? 'api/jobs/telegram.js (pilotTurnLimit + teto destino/dia)'
        : 'api/jobs/social.js (max_posts_per_day das configurações sociais)',
    }),
  });
}

// Guarda de prova: sem quem/quando/origem/tetos no registro, o pedido não
// é agendado (falha fechado antes do scheduler.now).
export function assertSchedulerNowRecord(record) {
  const pilot = record?.pilot || {};
  const complete = record?.event === 'scheduler.now'
    && SCHEDULER_NOW_ORIGINS[record.origin] === record.route
    && Boolean(clean(record.accountId))
    && Number.isFinite(Date.parse(record.requestedAt || ''))
    && ['dry-run', 'pilot', 'live'].includes(pilot.mode)
    && Number.isInteger(pilot.maxPerTurn) && pilot.maxPerTurn >= 1
    && Number.isInteger(pilot.maxPerDestinationDay) && pilot.maxPerDestinationDay >= 1;
  if (!complete) throw new Error('Registro scheduler.now incompleto: quem/quando/tetos são obrigatórios.');
  return record;
}

export function formatSchedulerNowLog(record) {
  return '[scheduler.now] ' + JSON.stringify(assertSchedulerNowRecord(record));
}
