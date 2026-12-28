// Desenho WhatsApp (Emerson/trio, 2026-12-27): inventário de destino,
// prévia de mensagem, ritmo seguro, consentimento, supressão de duplicada
// e canário separado. Núcleo puro, somente desenho/prévia: nada aqui envia,
// enfileira ou religa. A contenção piloto (lib/whatsapp-destination-core.js)
// continua a primeira porta; abrir WhatsApp exige go separado de Emerson,
// destino válido na lista explícita e tetos/freio contando o destino.
// Nenhuma função do painel sai; automático + avulso seguem o modelo.

import { evaluateWhatsappPilotContainment, whatsappDestinationType } from './whatsapp-destination-core.js';

export const WHATSAPP_DESIGN = Object.freeze({
  pilotDailyCapDesign: 1, // desenho: metade do piloto Telegram (2/destino/dia)
  minSpacingMinutes: 240,
  quietHours: { start: '21:30', end: '06:30', timezone: 'America/Sao_Paulo' },
  duplicateSuppressionDays: 7,
  canaryDailyCapDesign: 1,
});

const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);

// Inventário: classifica sem prometer entrega. COMMUNITY/outros sem
// entregador verificado ficam fora mesmo se listados.
export function inventoryWhatsappDestination(group = {}, context = {}) {
  const type = whatsappDestinationType(group);
  const containment = evaluateWhatsappPilotContainment({
    platform: group.platform, destinationId: group.id,
    pilotOpen: context.pilotOpen, pilotDestinationIds: context.pilotDestinationIds,
  });
  const deliverer = type === 'GROUP' ? 'PONTE_GRUPO' : type === 'CHANNEL' ? 'API_CANAL' : null;
  return {
    id: clean(group.id, 100), type, deliverer,
    active: String(group.status || 'ACTIVE').toUpperCase() === 'ACTIVE',
    hasExternalId: Boolean(clean(group.external_id ?? group.externalId)),
    inPilotList: containment.code !== 'WHATSAPP_PILOT_DESTINATION_NOT_ALLOWED'
      && String(group.platform || '').toUpperCase() === 'WHATSAPP',
    containmentCode: containment.code,
    eligibleForDesign: Boolean(deliverer) && containment.allowed,
    note: !deliverer ? 'Sem entregador verificado: cadastro/preparo apenas, nunca enfileira.'
      : !containment.allowed ? 'Contenção piloto mantida: desenho/prévia apenas, nada enfileira nem entrega.'
      : 'Na lista e etapa aberta: ainda exige destino válido, tetos, DISPATCHING block e confirmação no avulso.',
  };
}

// Consentimento: registro próprio, opt-out vence. Sem registro válido,
// desenho não avança (canal oficial segue regra da plataforma; grupo exige
// permissão de postar + consentimento registrado do destino).
export function evaluateWhatsappConsent(record = {}, now = new Date()) {
  if (record.optOutAt) return { ok: false, code: 'OPT_OUT' };
  if (!record.consentedAt) return { ok: false, code: 'NO_CONSENT_RECORD' };
  if (record.expiresAt && new Date(record.expiresAt) <= new Date(now)) return { ok: false, code: 'CONSENT_EXPIRED' };
  if (record.postingPermission !== true) return { ok: false, code: 'NO_POSTING_PERMISSION' };
  return { ok: true, code: 'CONSENT_OK' };
}

// Ritmo seguro (desenho): teto diário, espaçamento e silêncio noturno
// America/Sao_Paulo. Não substitui tetos/freio da porta única; soma a eles.
export function evaluateWhatsappRhythm({ sentToday = 0, lastSentAt = null, now = new Date() } = {}) {
  if (sentToday >= WHATSAPP_DESIGN.pilotDailyCapDesign) return { ok: false, code: 'DAILY_CAP_DESIGN' };
  if (lastSentAt && (new Date(now) - new Date(lastSentAt)) < WHATSAPP_DESIGN.minSpacingMinutes * 60000) {
    return { ok: false, code: 'MIN_SPACING' };
  }
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'America/Sao_Paulo' }).format(new Date(now)));
  const minute = Number(new Intl.DateTimeFormat('en-GB', { minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(new Date(now)));
  const mins = hour * 60 + minute;
  if (mins >= 21 * 60 + 30 || mins < 6 * 60 + 30) return { ok: false, code: 'QUIET_HOURS' };
  return { ok: true, code: 'RHYTHM_OK' };
}

// Supressão de duplicada: mesma oferta canônica no mesmo destino dentro da
// janela não repete; preço revalidado novo não fura a supressão sozinho.
export function isWhatsappDuplicate({ canonicalKey, destinationId, history = [], now = new Date() } = {}) {
  const cutoff = new Date(now).getTime() - WHATSAPP_DESIGN.duplicateSuppressionDays * 86400000;
  return history.some((h) => h.canonicalKey === canonicalKey && h.destinationId === destinationId
    && new Date(h.sentAt).getTime() >= cutoff);
}

// Prévia de mensagem: texto exato que sairia, marcado PRÉVIA, sem link
// inventado e sem enviar. Fallback mídia inválida = texto (decisão Emerson).
export function previewWhatsappMessage(offer = {}) {
  const lines = ['[PRÉVIA — nada enviado]', clean(offer.title, 160) || 'Oferta'];
  if (offer.price != null) lines.push(`R$ ${Number(offer.price).toFixed(2).replace('.', ',')}`);
  if (offer.store) lines.push(clean(offer.store, 80));
  if (offer.affiliateUrl) lines.push(clean(offer.affiliateUrl, 500));
  lines.push('Preço oficial revalidado ≤24h; expira em 48h sem revalidação.');
  return { dryRun: true, sendsNothing: true, mediaFallback: 'TEXT', text: lines.join('\n') };
}

// Canário separado: destino de teste fora da lista piloto, dado sintético
// rotulado, nunca conta como entrega real nem libera canal de verdade.
export function evaluateWhatsappCanary({ destinationId, canaryDestinationIds = [], synthetic = false } = {}) {
  if (!canaryDestinationIds.includes(destinationId)) return { ok: false, code: 'NOT_CANARY_DESTINATION' };
  if (synthetic !== true) return { ok: false, code: 'CANARY_SYNTHETIC_ONLY' };
  return { ok: true, code: 'CANARY_DESIGN_ONLY', countsAsRealDelivery: false };
}

// Avaliação completa do desenho, contenção primeiro.
export function evaluateWhatsappDesign({ group, context = {}, consent, rhythm, duplicate } = {}) {
  const inventory = inventoryWhatsappDestination(group, context);
  if (!inventory.eligibleForDesign) return { allowed: false, stage: 'CONTAINMENT', inventory };
  const c = evaluateWhatsappConsent(consent);
  if (!c.ok) return { allowed: false, stage: 'CONSENT', code: c.code, inventory };
  if (duplicate) return { allowed: false, stage: 'DUPLICATE', code: 'DUPLICATE_SUPPRESSED', inventory };
  const r = evaluateWhatsappRhythm(rhythm);
  if (!r.ok) return { allowed: false, stage: 'RHYTHM', code: r.code, inventory };
  return { allowed: true, stage: 'DESIGN_OK', inventory, sendsNothing: true };
}
