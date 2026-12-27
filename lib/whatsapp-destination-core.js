// Modelo Stitch/Emerson (2026-12-27): WhatsApp é canal automático como
// Telegram/site/app, com envio avulso (manual) em todos os canais. A
// contenção atual é porta de ETAPA do piloto — sem destino válido e sem
// abertura, nada entrega/enfileira —, não cadeado permanente: abrir exige
// (1) destino na lista explícita do piloto (IDs internos de promo_groups),
// (2) flag de abertura separada ligada por decisão de Emerson (padrão
// fechada), (3) destino válido por tipo/permissão/conexão verificada,
// (4) tetos/freio do piloto, (5) DISPATCHING block e (6) confirmação +
// idempotência no avulso. Destino novo válido fora da lista não entrega
// nem enfileira, no automático ou no manual, por qualquer entrada.
//
// WhatsApp GROUP × CHANNEL alinhados (Frente A, 2026-12-26).
//
// Bloqueio da auditoria: o produtor (autopilot) só enfileirava destino
// GROUP, o entregador de canal (api/jobs/whatsapp-channel.js) só atende
// CHANNEL, o entregador de grupo é a ponte n8n (claimNextWhatsapp em
// lib/whatsapp-rotation.js) e não há cron declarado do WhatsApp. Resultado:
// publicação nasceria morta, ocupando o freio até expirar em 48h.
//
// Regra única, pura e testável: destino WhatsApp só entra na fila se for
// entregável agora —
// - GROUP: existe conexão WhatsApp ACTIVE, com suporte a grupo confirmado,
//   grupo verificado e diagnóstico ≤24h (mesmo predicado do claim da ponte);
// - CHANNEL: a API de canal está configurada (URL HTTPS + chave presentes;
//   aqui só presença, nunca o valor) e o cron do canal for religado por
//   ordem explícita (template comentado em hatchable.toml; sem cron, o item
//   aguardaria — por isso o produtor exige também o flag de canal ligado).
// Sem destino entregável, nenhum candidato WhatsApp é gerado: a oferta segue
// para o Telegram e o freio não é ocupado por item morto.
// COMMUNITY continua sem entregador: nunca enfileira.

export const WHATSAPP_CHANNEL_ENABLED_CONFIG = 'radar_whatsapp_channel_enabled';
// Case canônico da config da URL do canal (hatchable.toml): minúsculas.
// Leitores antigos usavam WHATSAPP_CHANNEL_API_URL e nunca viam o valor.
export const WHATSAPP_CHANNEL_API_URL_CONFIG = 'whatsapp_channel_api_url';
export const WHATSAPP_CHANNEL_API_KEY_CONFIG = 'WHATSAPP_CHANNEL_API_KEY';
// Contenção piloto: lista explícita de destinos permitidos (IDs internos,
// vazia por padrão) + flag de abertura separada (fechada por padrão).
export const WHATSAPP_PILOT_DESTINATION_IDS_CONFIG = 'radar_whatsapp_pilot_destination_ids';
export const WHATSAPP_PILOT_OPEN_CONFIG = 'radar_whatsapp_pilot_open';

export function parseWhatsappPilotDestinationIds(raw) {
  const values = Array.isArray(raw) ? raw : String(raw ?? '').split(/[,;\s]+/);
  const ids = [];
  for (const value of values) {
    const id = String(value ?? '').trim().slice(0, 100);
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(id)) continue;
    if (!ids.includes(id)) ids.push(id);
    if (ids.length >= 100) break;
  }
  return ids;
}

export function isWhatsappPilotOpen(raw) {
  return String(raw ?? '').trim().toLowerCase() === 'true';
}

// Porta de etapa do piloto: vale para automático, avulso/manual,
// recorrência, PUT de publicação e claim de fila preexistente.
export function evaluateWhatsappPilotContainment({ platform, destinationId, pilotOpen, pilotDestinationIds } = {}) {
  if (String(platform || '').toUpperCase() !== 'WHATSAPP') return { allowed: true, code: 'NOT_WHATSAPP' };
  if (!isWhatsappPilotOpen(pilotOpen)) {
    return { allowed: false, code: 'WHATSAPP_PILOT_NOT_OPEN', status: 423,
      message: 'WhatsApp em contenção piloto: a etapa ainda não foi aberta por decisão de Emerson (radar_whatsapp_pilot_open=false). Nada foi enfileirado nem entregue; automático e avulso seguem o mesmo modelo dos outros canais quando a etapa abrir.' };
  }
  const allowedIds = parseWhatsappPilotDestinationIds(pilotDestinationIds);
  if (!allowedIds.includes(String(destinationId ?? '').trim())) {
    return { allowed: false, code: 'WHATSAPP_PILOT_DESTINATION_NOT_ALLOWED', status: 423,
      message: 'Destino WhatsApp fora da lista explícita do piloto (radar_whatsapp_pilot_destination_ids): mesmo válido, não enfileira nem entrega nesta etapa. Inclua o ID interno do destino na lista para participar do piloto.' };
  }
  return { allowed: true, code: 'WHATSAPP_PILOT_ALLOWED' };
}

const clean = (value, max = 200) => String(value ?? '').trim().slice(0, max);

export function whatsappDestinationType(group = {}) {
  return clean(group.whatsapp_destination_type ?? group.destinationType ?? 'GROUP', 20).toUpperCase() || 'GROUP';
}

// Conexão de grupo utilizável agora (espelha claimNextWhatsapp/recorrência).
export function isGroupConnectionUsable(connection = {}, externalId = '', now = new Date()) {
  if (String(connection.status || '').toUpperCase() !== 'ACTIVE') return false;
  if (!clean(connection.external_id ?? connection.externalId)) return false;
  const supported = connection.group_messaging_supported ?? connection.groupMessagingSupported;
  if (supported !== true) return false;
  const verified = connection.verified_groups ?? connection.verifiedGroups;
  const groups = Array.isArray(verified) ? verified.map((v) => clean(v)) : [];
  if (!groups.includes(clean(externalId))) return false;
  const lastVerified = connection.last_verified_at ?? connection.lastVerifiedAt;
  const verifiedMs = lastVerified ? new Date(lastVerified).getTime() : NaN;
  if (!Number.isFinite(verifiedMs)) return false;
  const ageMs = new Date(now).getTime() - verifiedMs;
  return ageMs >= 0 && ageMs <= 24 * 60 * 60 * 1000;
}

export function isDeliverableWhatsappDestination(group = {}, context = {}) {
  const now = context.now ? new Date(context.now) : new Date();
  if (String(group.platform || '').toUpperCase() !== 'WHATSAPP') return { deliverable: false, reason: 'NOT_WHATSAPP' };
  if (String(group.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') return { deliverable: false, reason: 'DESTINATION_INACTIVE' };
  const externalId = clean(group.external_id ?? group.externalId);
  if (!externalId) return { deliverable: false, reason: 'NO_EXTERNAL_ID' };
  const type = whatsappDestinationType(group);
  const containment = evaluateWhatsappPilotContainment({
    platform: group.platform, destinationId: group.id,
    pilotOpen: context.pilotOpen, pilotDestinationIds: context.pilotDestinationIds,
  });
  if (!containment.allowed) return { deliverable: false, type, reason: containment.code };
  if (type === 'GROUP') {
    const connections = Array.isArray(context.connections) ? context.connections : [];
    const usable = connections.some((connection) => isGroupConnectionUsable(connection, externalId, now));
    return usable
      ? { deliverable: true, type, reason: 'GROUP_CONNECTION_VERIFIED' }
      : { deliverable: false, type, reason: 'GROUP_WITHOUT_VERIFIED_CONNECTION' };
  }
  if (type === 'CHANNEL') {
    if (context.channelEnabled !== true) return { deliverable: false, type, reason: 'CHANNEL_NOT_ENABLED' };
    if (context.channelApiConfigured !== true) return { deliverable: false, type, reason: 'CHANNEL_API_NOT_CONFIGURED' };
    return { deliverable: true, type, reason: 'CHANNEL_API_CONFIGURED' };
  }
  return { deliverable: false, type, reason: 'DESTINATION_TYPE_WITHOUT_DELIVERER' };
}

// Seleção do destino WhatsApp de uma oferta: só entre entregáveis, com a
// mesma preferência de categoria do produtor anterior (categoria exata >
// geral/sem categoria; desempate estável por id). Sem entregável: null e o
// motivo agregado, para log/resumo — nunca candidato morto para o freio.
export function selectWhatsappDestination(groups = [], offer = {}, context = {}) {
  const whatsapp = groups.filter((group) => String(group.platform || '').toUpperCase() === 'WHATSAPP');
  const evaluated = whatsapp.map((group) => ({ group, ...isDeliverableWhatsappDestination(group, context) }));
  const deliverable = evaluated
    .filter((entry) => entry.deliverable)
    .filter(({ group }) => group.category_id == null || group.category_id === 'cat-gerais' || group.category_id === offer.category_id)
    .sort((a, b) => Number(b.group.category_id === offer.category_id) - Number(a.group.category_id === offer.category_id)
      || String(a.group.id).localeCompare(String(b.group.id)));
  if (deliverable.length) return { group: deliverable[0].group, type: deliverable[0].type, reason: deliverable[0].reason, skipped: evaluated.filter((e) => !e.deliverable).length };
  const reasons = [...new Set(evaluated.map((entry) => entry.reason))];
  return { group: null, type: null, reason: whatsapp.length ? reasons.join(',') : 'NO_WHATSAPP_DESTINATION', skipped: evaluated.length };
}

// Avulso/manual de WhatsApp no modelo Stitch/Emerson: mesma porta de etapa
// do automático (lista do piloto + flag de abertura), mais confirmação
// explícita, conexão verificada ≤24h (GROUP) ou canal pronto (CHANNEL),
// tetos/freio e idempotência no chamador, e registro em activity_log
// (enfileiramento e recusa). A antiga trava dura
// (radar_whatsapp_manual_locked) foi substituída pela contenção piloto:
// a config legada não abre nem fecha nada sozinha.
export const WHATSAPP_MANUAL_LOCKED_CONFIG = 'radar_whatsapp_manual_locked';

// Compatibilidade: "travado" = contenção piloto fechada para este destino.
export function isWhatsappManualLocked({ pilotOpen, pilotDestinationIds, destinationId } = {}) {
  return !evaluateWhatsappPilotContainment({
    platform: 'WHATSAPP', destinationId, pilotOpen, pilotDestinationIds,
  }).allowed;
}

export function evaluateWhatsappManualSend({ platform, destinationId, destinationType, pilotOpen, pilotDestinationIds, confirmed, connectionVerified24h, channelReady } = {}) {
  if (String(platform || '').toUpperCase() !== 'WHATSAPP') return { allowed: true, code: 'NOT_WHATSAPP' };
  const type = String(destinationType || 'GROUP').toUpperCase();
  // Tipo sem entregador (ex.: COMMUNITY) é incapacidade permanente (412) e
  // precede a contenção piloto (423, etapa temporária): abrir o piloto
  // nunca torna comunidade entregável.
  if (type !== 'GROUP' && type !== 'CHANNEL') {
    return { allowed: false, code: 'WHATSAPP_DESTINATION_WITHOUT_DELIVERER', status: 412, message: 'Este conector ainda não tem suporte verificado para comunidades WhatsApp.' };
  }
  const containment = evaluateWhatsappPilotContainment({ platform, destinationId, pilotOpen, pilotDestinationIds });
  if (!containment.allowed) return containment;
  if (confirmed !== true && String(confirmed).toLowerCase() !== 'true') {
    return { allowed: false, code: 'WHATSAPP_MANUAL_CONFIRMATION_REQUIRED', status: 400, message: 'Confirmação explícita necessária para enfileirar envio avulso de WhatsApp.' };
  }
  if (type === 'GROUP' && connectionVerified24h !== true) {
    return { allowed: false, code: 'WHATSAPP_GROUP_CONNECTION_UNVERIFIED', status: 412, message: 'Grupo WhatsApp sem conexão verificada nas últimas 24 horas: nada foi enfileirado.' };
  }
  if (type === 'CHANNEL' && channelReady !== true) {
    return { allowed: false, code: 'WHATSAPP_CHANNEL_NOT_READY', status: 412, message: 'Canal WhatsApp ainda não está habilitado: ligue radar_whatsapp_channel_enabled e configure a API do canal antes de usar este destino.' };
  }
  return { allowed: true, code: 'WHATSAPP_MANUAL_ALLOWED' };
}
