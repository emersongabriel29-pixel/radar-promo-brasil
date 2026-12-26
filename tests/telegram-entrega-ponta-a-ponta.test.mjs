// Teste de entrega Telegram ponta a ponta — PREPARADO, sem envio real.
//
// Bloqueio nº 6 da auditoria (2026-12-26): nenhuma entrega real comprovada
// desde 2026-11-08. Este teste prova bot → canal → receipt quando Emerson
// autorizar o piloto observado, e fica PULADO por padrão: só roda com as
// três variáveis explícitas abaixo, nunca em CI nem na suíte comum.
//
// Para executar (somente com ordem explícita de Emerson, destino de teste):
//   RADAR_TELEGRAM_E2E=1 \
//   RADAR_TELEGRAM_E2E_BOT_TOKEN=<token do bot, fora do Git> \
//   RADAR_TELEGRAM_E2E_CHAT_ID=<chat/canal de teste> \
//   node --test tests/telegram-entrega-ponta-a-ponta.test.mjs
//
// Envia UMA mensagem identificada como teste e a apaga em seguida quando a
// API permite. Nenhum token/chat real fica gravado neste arquivo.
import test from 'node:test';
import assert from 'node:assert/strict';

const enabled = process.env.RADAR_TELEGRAM_E2E === '1';
const token = String(process.env.RADAR_TELEGRAM_E2E_BOT_TOKEN || '').trim();
const chatId = String(process.env.RADAR_TELEGRAM_E2E_CHAT_ID || '').trim();
const ready = enabled && token.length >= 20 && chatId.length > 0;

test('entrega Telegram ponta a ponta (piloto observado, envio real só com opt-in explícito)', { skip: ready ? false : 'preparado; defina RADAR_TELEGRAM_E2E=1 + token + chat de teste para executar com autorização' }, async () => {
  const stamp = new Date().toISOString();
  const send = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: `Radar Promo Brasil — teste de entrega ponta a ponta (piloto) em ${stamp}. Mensagem de teste, será apagada.`,
      disable_notification: true,
    }),
    signal: AbortSignal.timeout(15000),
  });
  const sent = await send.json().catch(() => ({}));
  assert.equal(send.ok, true, 'sendMessage deve responder ok');
  assert.equal(sent.ok, true);
  assert.ok(sent.result?.message_id, 'receipt com message_id comprova a entrega');
  // Limpeza best-effort: apagar a mensagem de teste do destino.
  await fetch(`https://api.telegram.org/bot${token}/deleteMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, message_id: sent.result.message_id }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
});
