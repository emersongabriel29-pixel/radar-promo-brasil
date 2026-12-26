export function validBotToken(token){
  return /^\d{6,14}:[A-Za-z0-9_-]{20,}$/.test(String(token||'').trim());
}

export function buildTelegramCaption(message,affiliateUrl,max=1024){
  const link=String(affiliateUrl||'').trim();
  const body=String(message||'').trim();
  const suffix=link?'\n\n🛒 Ver oferta: '+link:'';
  const room=Math.max(0,max-suffix.length);
  if(body.length<=room)return body+suffix;
  let clipped='';
  for(const char of body){if((clipped+char).length>Math.max(0,room-1))break;clipped+=char;}
  return clipped+'…'+suffix;
}
// Fase E (2026-12-26): erro permanente de destino (chat inexistente, bot
// bloqueado/removido) não é falha do bot: a publicação vai para FAILED com
// motivo de roteamento, sem incrementar failure_count (com 1 bot só, um
// grupo com ID errado degradaria o bot e bloquearia os demais destinos).
// Erro transitório/429 mantém RETRY com backoff/retry_after.
export function classifyTelegramDeliveryError(error) {
  const status = Number(error?.status) || 0;
  const message = String(error?.message || '');
  if (status === 400 && /chat not found/i.test(message)) return { permanentDestination: true, reason: 'BLOCKED_ROUTING_CHAT_NOT_FOUND' };
  if (status === 403) return { permanentDestination: true, reason: 'BLOCKED_ROUTING_BOT_FORBIDDEN' };
  if (status === 400 && /chat_id is empty|peer_id_invalid|user not found/i.test(message)) return { permanentDestination: true, reason: 'BLOCKED_ROUTING_INVALID_DESTINATION' };
  return { permanentDestination: false, reason: null };
}

// Teto de tentativas do Telegram (Fase E): alinhado à promoção legacy
// (attempts<5). Falha explícita não recircula para sempre (DLQ lógica).
export const TELEGRAM_MAX_ATTEMPTS = 5;

// Truncamento seguro de HTML do Telegram (Fase E): cortar depois de gerar
// <b>/<s> podia partir tag/entidade e o Telegram respondia 400 "can't
// parse entities". Remove tag/entidade parcial no fim e fecha as tags
// abertas, respeitando o limite.
export function truncateTelegramHtml(html, max) {
  const limit = Math.max(0, Math.floor(Number(max) || 0));
  let out = String(html || '');
  if (out.length <= limit) return out;
  out = out.slice(0, limit);
  out = out.replace(/<[^>]*$/, '').replace(/&[#a-zA-Z0-9]*$/, '');
  for (const tag of ['b', 's']) {
    const opens = (out.match(new RegExp('<' + tag + '>', 'g')) || []).length;
    const closes = (out.match(new RegExp('</' + tag + '>', 'g')) || []).length;
    for (let i = closes; i < opens; i++) {
      if (out.length + tag.length + 3 > limit) out = out.slice(0, Math.max(0, limit - (tag.length + 3))).replace(/<[^>]*$/, '').replace(/&[#a-zA-Z0-9]*$/, '');
      out += '</' + tag + '>';
    }
  }
  return out.slice(0, limit);
}
