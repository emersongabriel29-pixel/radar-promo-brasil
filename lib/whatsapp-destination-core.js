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

// J5 (2026-12-27): trava do envio MANUAL de WhatsApp, reversível por
// configuração, enquanto Emerson não decide entre trava dura permanente e
// lista de destinos permitidos. Padrão FECHADO: sem a config, ou com
// qualquer valor que não seja o destravamento explícito 'false', o manual
// de WhatsApp não enfileira (função continua existindo e visível; Telegram
// e o automático não são afetados). Destravado, ainda exige: confirmação
// explícita na requisição, conexão verificada ≤24h (GROUP) ou canal
// habilitado+configurado (CHANNEL) e registro em activity_log na mesma
// transação do enfileiramento. Para destravar: salvar
// radar_whatsapp_manual_locked=false no Configure/Setup do Hatchable;
// para travar de novo: 'true' ou remover o valor.
export const WHATSAPP_MANUAL_LOCKED_CONFIG = 'radar_whatsapp_manual_locked';

export function isWhatsappManualLocked(configValue) {
  // Trava dura por decisão de Emerson (2026-12-27): configuração nenhuma
  // destrava o manual de WhatsApp. Reabrir exige nova decisão e código.
  void configValue;
  return true;
}

export function evaluateWhatsappManualSend({ platform, destinationType, lockValue, confirmed, connectionVerified24h, channelReady } = {}) {
  if (String(platform || '').toUpperCase() !== 'WHATSAPP') return { allowed: true, code: 'NOT_WHATSAPP' };
  if (isWhatsappManualLocked(lockValue)) {
    return { allowed: false, code: 'WHATSAPP_MANUAL_LOCKED', status: 423, message: 'Envio manual de WhatsApp travado por decisão do dono. Nada foi enfileirado. A função continua visível; o automático e o Telegram não são afetados.' };
  }
  if (confirmed !== true && String(confirmed).toLowerCase() !== 'true') {
    return { allowed: false, code: 'WHATSAPP_MANUAL_CONFIRMATION_REQUIRED', status: 400, message: 'Confirmação explícita necessária para enfileirar envio manual de WhatsApp.' };
  }
  const type = String(destinationType || 'GROUP').toUpperCase();
  if (type === 'GROUP' && connectionVerified24h !== true) {
    return { allowed: false, code: 'WHATSAPP_GROUP_CONNECTION_UNVERIFIED', status: 412, message: 'Grupo WhatsApp sem conexão verificada nas últimas 24 horas: nada foi enfileirado.' };
  }
  if (type === 'CHANNEL' && channelReady !== true) {
    return { allowed: false, code: 'WHATSAPP_CHANNEL_NOT_READY', status: 412, message: 'Canal WhatsApp ainda não está habilitado: ligue radar_whatsapp_channel_enabled e configure a API do canal antes de usar este destino.' };
  }
  if (type !== 'GROUP' && type !== 'CHANNEL') {
    return { allowed: false, code: 'WHATSAPP_DESTINATION_WITHOUT_DELIVERER', status: 412, message: 'Este conector ainda não tem suporte verificado para comunidades WhatsApp.' };
  }
  return { allowed: true, code: 'WHATSAPP_MANUAL_ALLOWED' };
}
