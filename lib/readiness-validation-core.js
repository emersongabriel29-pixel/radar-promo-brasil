// Validação de prontidão J10 — núcleo puro (frente 2 do portal 100%,
// aprovado por Emerson em 2026-12-29, "Faça tudo"). Fecha as duas
// divergências nomeadas em BLOQUEADORES-J2-J6-J10-2026-12-27.md:
// 1. o segredo do webhook Telegram tinha dois critérios: readiness e
//    webhook-setup exigiam ^[A-Za-z0-9_-]{32,256}$, mas o recebimento
//    (api/telegram/incoming.js) aceitava >= 32 caracteres de qualquer
//    alfabeto — segredo fora do padrão aparecia "inválido" no readiness
//    e funcionaria no recebimento. Agora os três usam este helper.
// 2. o contato de incidentes contava pronto só pela presença
//    (Boolean(email)); o cadastro em Segurança (api/growth.js) valida
//    formato, mas um valor legado inválido contaria READY. Agora o
//    readiness revalida o mesmo formato do cadastro.
// Nenhum valor de segredo ou e-mail sai daqui: só booleanos.

export const TELEGRAM_WEBHOOK_SECRET_PATTERN = /^[A-Za-z0-9_-]{32,256}$/;
export const INCIDENT_EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

export function isValidTelegramWebhookSecret(value) {
  return TELEGRAM_WEBHOOK_SECRET_PATTERN.test(String(value ?? ''));
}

export function isValidIncidentEmail(value) {
  return INCIDENT_EMAIL_PATTERN.test(String(value ?? '').trim());
}

// Estado do contato para o readiness, sem expor o e-mail:
// READY só com formato válido; presente mas inválido é nomeado como
// inválido (não como ausente), para a correção ser óbvia no painel.
export function incidentContactState(value) {
  const email = String(value ?? '').trim();
  if (!email) return { ready: false, state: 'MISSING' };
  if (!isValidIncidentEmail(email)) return { ready: false, state: 'INVALID_FORMAT' };
  return { ready: true, state: 'READY' };
}
