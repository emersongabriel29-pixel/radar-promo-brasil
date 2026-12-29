// Classificação não sensível de erro AliExpress (extração de #94/#93,
// refeita sobre a main). O log só pode carregar kind/providerCode/requestId:
// nunca mensagem, credencial, assinatura ou corpo da resposta.
const cleanCode = value => {
  const text = String(value ?? '').trim().slice(0, 80);
  return /^[A-Za-z0-9._:-]+$/.test(text) ? text : null;
};

export function classifyAliExpressError(error = {}) {
  const status = Number(error?.status) || 502;
  const providerCode = cleanCode(error?.providerCode ?? error?.code);
  const requestId = cleanCode(error?.requestId);
  let kind = 'UNKNOWN';
  if (providerCode) kind = 'PROVIDER_ERROR';
  else if (status === 412) kind = 'CONFIGURATION';
  else if (status === 400) kind = 'INVALID_REQUEST';
  else if (error?.name === 'TimeoutError' || error?.name === 'AbortError') kind = 'TIMEOUT';
  else if (status >= 500) kind = 'GATEWAY_ERROR';
  return { kind, providerCode, requestId };
}
