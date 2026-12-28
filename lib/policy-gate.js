// Porta única de política (2026-12-27, autorização "100% full trio").
//
// TODOS os caminhos que enfileiram, claimam ou entregam passam por aqui:
// automático (autopilot), manual avulso, pull da ponte WhatsApp GROUP,
// scheduler Telegram, entregador de canal WhatsApp, recorrência, lote,
// Clone, Criação rápida, Agente Social/autopilot social. Nenhuma função
// foi removida: a porta decide e registra; quem chama continua existindo.
//
// Regras aplicadas numa decisão só, nesta ordem:
// 1. dry-run do piloto: prévia, zero entrega/claim;
// 2. contenção piloto WhatsApp: lista explícita vazia (ou etapa fechada)
//    barra qualquer destino WhatsApp, automático ou avulso;
// 3. mídia inválida cai pra texto (decisão Emerson 2026-12-27 22:04 —
//    ver lib/media-policy.js): a porta permite com mediaFallback='text'
//    registrado; tetos/freio/contenção continuam valendo igual;
// 4. idempotência: chave já existente não duplica;
// 5. teto do turno (piloto: 2 no total) contando TODOS os caminhos
//    juntos — o livro é a tabela publications: DISPATCHING de qualquer
//    caminho ocupa vaga do turno, PUBLISHED de hoje ocupa o teto do dia;
// 6. teto por destino/dia (piloto: 2) com fronteira do dia em
//    America/Sao_Paulo, contando PUBLISHED hoje + DISPATCHING;
// 7. freio de profundidade da fila (56/destino, 672 total).
// DISPATCHING block (preço >24h/48h) continua em lib/offer-expiry.js
// (settleDispatchRecheck) e é invocado por todos os entregadores após o
// claim; a porta não o substitui, só garante que nenhum caminho claim
// sem passar pelos tetos acima.
//
// Corrida entre turnos: os claims já serializam na trava da conta
// (SELECT ... FROM accounts FOR UPDATE, padrão do repo) dentro da mesma
// transação do UPDATE de claim; policyClaimGuardSql() embute os tetos
// DENTRO desse UPDATE, então a contagem é relida sob a trava — turno
// concorrente de outro caminho enxerga o DISPATCHING já commitado e é
// recusado pela guarda, não por uma leitura prévia solta.
//
// Núcleo puro (sem Hatchable): configuração (piloto/contenção/freio) é
// carregada pelos loaders existentes e passada no contexto; registro de
// decisão recebe o db por parâmetro.
import { parsePilotConfig } from './pilot-core.js';
import { evaluateWhatsappPilotContainment } from './whatsapp-destination-core.js';
import { parseQueueLimits } from './queue-core.js';
import { validateOfferMedia } from './media-policy.js';

export const POLICY_TIMEZONE = 'America/Sao_Paulo';

export const POLICY_ENTRIES = Object.freeze([
  'automatic',        // lib/autopilot.js enqueueMatches (todos os produtores)
  'manual',           // api/data.js publicação avulsa + PUT reenfileirar
  'quick-create',     // Criação rápida (api/data.js entity offer)
  'batch',            // api/batches.js lote manual
  'recurrence',       // lib/recurrences.js
  'scheduler',        // api/jobs/telegram.js + scheduler.now manual
  'whatsapp-pull',    // api/n8n/bridge.js pull GROUP
  'whatsapp-channel', // api/jobs/whatsapp-channel.js
  'clone',            // api/clone/whatsapp-incoming.js (só importa, não publica)
  'social',           // lib/social-autopilot.js preparar/despachar
  'social-agent',     // api/agents/social-media.js (só rascunho)
]);

// Fronteira do dia America/Sao_Paulo (independente do timezone da conta
// ou do servidor): chave YYYY-MM-DD e instante UTC da meia-noite local.
export function saoPauloDayKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: POLICY_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(date));
}

export function saoPauloDayStart(date = new Date()) {
  const day = saoPauloDayKey(date);
  // Offset local no dia: diferença entre o relógio de parede SP e UTC.
  const probe = new Date(day + 'T12:00:00Z');
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: POLICY_TIMEZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(probe).map((x) => [x.type, x.value]));
  const wallAsUtc = Date.parse(day + 'T' + parts.hour + ':' + parts.minute + ':' + parts.second + 'Z');
  const offsetMs = wallAsUtc - probe.getTime();
  return new Date(Date.parse(day + 'T00:00:00Z') - offsetMs);
}

// Fragmento SQL da meia-noite de hoje em America/Sao_Paulo (mesma
// expressão já usada pelos entregadores, agora centralizada).
export const policyDayStartSql = () =>
  "(date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo')";

const int = (value) => Math.max(0, Math.floor(Number(value) || 0));

// Contagens do livro único (publications) para a porta: entregues hoje
// (fronteira SP) + em voo (DISPATCHING), por destino e no total, de
// TODOS os caminhos juntos — automático, manual, ponte, canal,
// recorrência e lote escrevem na mesma tabela.
export async function loadPolicyCounts(db, accountId, groupIds = null) {
  const rows = (await db.query(`
    SELECT group_id,
      count(*) FILTER (WHERE status='PUBLISHED' AND published_at >= ${policyDayStartSql()})::int AS published_today,
      count(*) FILTER (WHERE status='DISPATCHING')::int AS dispatching
    FROM publications
    WHERE account_id=$1
      AND (status='DISPATCHING' OR (status='PUBLISHED' AND published_at >= ${policyDayStartSql()}))
      AND ($2::text[] IS NULL OR group_id=ANY($2::text[]))
    GROUP BY group_id`, [accountId, groupIds && groupIds.length ? groupIds : null])).rows;
  const byDestination = {};
  let dispatchingTotal = 0;
  let publishedTodayTotal = 0;
  for (const row of rows) {
    byDestination[row.group_id] = {
      publishedToday: int(row.published_today),
      dispatching: int(row.dispatching),
      usedToday: int(row.published_today) + int(row.dispatching),
    };
    dispatchingTotal += int(row.dispatching);
    publishedTodayTotal += int(row.published_today);
  }
  return { byDestination, dispatchingTotal, publishedTodayTotal, dayKey: saoPauloDayKey() };
}

// Guarda atômica dos tetos do piloto para embutir no UPDATE de claim
// (sob a trava da conta). Inteiros interpolados vêm de parsePilotConfig
// (clampados), nunca de entrada do usuário. Fora do piloto: sem guarda
// (live restaura o ritmo configurado; dry-run nem chega ao claim).
export function policyClaimGuardSql(pilot, alias = 'p') {
  const config = parsePilotConfig(pilot || {});
  if (config.mode !== 'pilot') return '';
  return `AND (SELECT count(*) FROM publications policy_day
      WHERE policy_day.account_id=${alias}.account_id AND policy_day.group_id=${alias}.group_id
        AND (policy_day.status='DISPATCHING'
          OR (policy_day.status='PUBLISHED' AND policy_day.published_at >= ${policyDayStartSql()}))) < ${config.maxPerDestinationDay}
    AND (SELECT count(*) FROM publications policy_turn
      WHERE policy_turn.account_id=${alias}.account_id AND policy_turn.status='DISPATCHING') < ${config.maxPerTurn}`;
}

const refuse = (code, status, message, extra = {}) => ({ allowed: false, code, status, message, ...extra });

// Decisão pura da porta. counts = saída de loadPolicyCounts (ou objeto
// equivalente); turnUsed = vagas do turno já consumidas nesta invocação
// (somadas ao DISPATCHING de todos os caminhos); queueDepth = profundidade
// atual do freio {destination,total} quando o caminho enfileira.
export function evaluatePolicyGate({
  entry,
  platform = '',
  destinationId = '',
  destinationType = '',
  pilot = null,
  whatsapp = null,
  counts = null,
  turnUsed = 0,
  queueDepth = null,
  queueLimits = null,
  idempotencyKey = '',
  existingIdempotencyKeys = null,
  media = null,
  contentType = 'PROMOTION',
  delivery = false,
  turnCapApplies = null,
} = {}) {
  const config = parsePilotConfig(pilot || {});
  const base = {
    entry: POLICY_ENTRIES.includes(entry) ? entry : 'unknown',
    pilotMode: config.mode,
    maxPerTurn: config.maxPerTurn,
    maxPerDestinationDay: config.maxPerDestinationDay,
    dayKey: saoPauloDayKey(),
  };
  if (!POLICY_ENTRIES.includes(entry)) {
    return refuse('POLICY_ENTRY_UNKNOWN', 500, 'Caminho sem porta de política registrada: ' + String(entry || ''), base);
  }
  if (delivery && config.mode === 'dry-run') {
    return refuse('PILOT_DRY_RUN', 423, 'Piloto em dry-run: prévia apenas, nenhuma entrega.', base);
  }
  const containment = evaluateWhatsappPilotContainment({
    platform, destinationId,
    pilotOpen: whatsapp?.pilotOpen, pilotDestinationIds: whatsapp?.pilotDestinationIds,
  });
  if (!containment.allowed) return refuse(containment.code, containment.status, containment.message, base);
  let mediaFallback = null;
  if (media) {
    const checked = validateOfferMedia({ contentType, imageUrl: media.imageUrl, imageStorageKey: media.imageStorageKey });
    if (!checked.valid) mediaFallback = { fallback: 'text', media: checked };
  }
  const key = String(idempotencyKey || '').trim();
  if (key && existingIdempotencyKeys && new Set(existingIdempotencyKeys).has(key)) {
    return refuse('POLICY_DUPLICATE_IDEMPOTENCY', 409, 'Chave de idempotência já existente: nada duplicado foi enfileirado.', base);
  }
  if (config.mode === 'pilot' && delivery) {
    const inFlight = int(counts?.dispatchingTotal);
    // Enfileirar não consome vaga do turno (quem consome é o claim);
    // caminhos de enqueue pedem só o teto do dia via turnCapApplies=false.
    if ((turnCapApplies ?? delivery) && inFlight + int(turnUsed) >= config.maxPerTurn) {
      return refuse('PILOT_TURN_CAP', 429,
        'Teto do turno do piloto atingido (' + config.maxPerTurn + ' no total, contando todos os caminhos).',
        { ...base, dispatchingTotal: inFlight, turnUsed: int(turnUsed) });
    }
    const destination = counts?.byDestination?.[destinationId];
    const usedToday = int(destination?.usedToday);
    if (destinationId && usedToday >= config.maxPerDestinationDay) {
      return refuse('PILOT_DESTINATION_DAY_CAP', 429,
        'Teto diário do piloto neste destino atingido (' + config.maxPerDestinationDay + '/dia, America/Sao_Paulo, contando todos os caminhos).',
        { ...base, usedToday });
    }
  }
  if (queueDepth) {
    const limits = parseQueueLimits(queueLimits || {});
    if (int(queueDepth.destination) >= limits.perDestination) {
      return refuse('QUEUE_FULL_DESTINATION', 429,
        'Freio da fila: destino cheio (' + int(queueDepth.destination) + '/' + limits.perDestination + ').',
        { ...base, limits });
    }
    if (int(queueDepth.total) >= limits.total) {
      return refuse('QUEUE_FULL_TOTAL', 429,
        'Freio da fila: total cheio (' + int(queueDepth.total) + '/' + limits.total + ').',
        { ...base, limits });
    }
  }
  return { allowed: true, code: mediaFallback ? 'POLICY_ALLOWED_MEDIA_TEXT_FALLBACK' : 'POLICY_ALLOWED', ...base, destinationType: String(destinationType || ''), ...(mediaFallback || {}) };
}

// Vagas restantes do turno/dia para dimensionar um lote de claims sem
// furar os tetos mesmo com outro caminho em voo.
export function policyTurnSlots({ pilot = null, counts = null, turnUsed = 0 } = {}) {
  const config = parsePilotConfig(pilot || {});
  if (config.mode === 'dry-run') return 0;
  if (config.mode !== 'pilot') return Number.MAX_SAFE_INTEGER;
  return Math.max(0, config.maxPerTurn - int(counts?.dispatchingTotal) - int(turnUsed));
}

export function policyDestinationDaySlots({ pilot = null, counts = null, destinationId = '' } = {}) {
  const config = parsePilotConfig(pilot || {});
  if (config.mode === 'dry-run') return 0;
  if (config.mode !== 'pilot') return Number.MAX_SAFE_INTEGER;
  return Math.max(0, config.maxPerDestinationDay - int(counts?.byDestination?.[destinationId]?.usedToday));
}

// Registro de aceite/recusa em activity_log (visível no painel), sem ID
// externo, telefone ou segredo. Falha ao registrar não muda a decisão.
export async function recordPolicyDecision(db, accountId, decision, { offerId, groupId, publicationId, scheduleId } = {}) {
  if (!db || !accountId || !decision) return false;
  try {
    await db.query(
      "INSERT INTO activity_log(account_id,event_type,title,details,status) VALUES($1,$2,$3,$4,$5)",
      [accountId,
        decision.allowed ? 'POLICY_GATE_ALLOWED' : 'POLICY_GATE_REFUSED',
        decision.allowed ? 'Porta de política: aceite' : 'Porta de política: recusa',
        [
          'code=' + String(decision.code || ''),
          'entry=' + String(decision.entry || 'unknown'),
          'mode=' + String(decision.pilotMode || ''),
          'day=' + String(decision.dayKey || saoPauloDayKey()),
          offerId ? 'offer=' + offerId : '',
          groupId ? 'group=' + groupId : '',
          publicationId ? 'publication=' + publicationId : '',
          scheduleId ? 'schedule=' + scheduleId : '',
        ].filter(Boolean).join(' '),
        decision.allowed ? 'SUCCESS' : 'BLOCKED'],
    );
    return true;
  } catch (error) {
    console.error('[policy-gate] activity_log da decisão falhou', JSON.stringify({
      accountId, code: decision.code, entry: decision.entry,
      error: String(error?.code || error?.name || 'ERROR').slice(0, 60),
    }));
    return false;
  }
}
