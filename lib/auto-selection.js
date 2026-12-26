// Modelo AUTOMÁTICO (decisão de Emerson, 2026-12-26): envio automático,
// sem avaliação/aprovação humana. A avaliação acontece só na saída da API:
// o ranking composto existente (lib/publication-priority.js — mais vendidos,
// rating, desconto, histórico, loja oficial, comissão) decide quem entra na
// fila. Aprovação automática somente até encher o freio de profundidade
// (56/destino, 672 total, lib/queue-core.js); quem não cabe fica PENDING,
// é reranqueado no ciclo seguinte e expira em 48h sem revalidação oficial.
// Elegibilidade factual (lib/offer-flow-policy.js), preço oficial
// OFFICIAL_API ≤24h batendo com o preço atual, regra das 48h e teto de IA
// R$ 0 permanecem. Humano vira override (PUT em api/data.js continua
// existindo; rejeição manual REJECTED nunca é reaprovada pelo seletor).
// Sem limiar comercial mínimo e sem teto diário comercial novo: o único
// limite é a capacidade real da fila (freio existente). Pendência registrada
// para Emerson: teto operacional diário por destino, se quiser um, é
// decisão dele — nenhum número novo foi inventado aqui.

export const AUTO_APPROVAL_MARKER = 'AUTO_APPROVED_RANKING_V1';
export const AUTO_VALIDATED_MARKER = 'AUTO_VALIDATED';

export function isOfficialPriceFresh(verifiedAt, now = new Date(), maxHours = 24) {
  const t = verifiedAt ? new Date(verifiedAt).getTime() : NaN;
  return Number.isFinite(t) && t <= now.getTime() && now.getTime() - t <= maxHours * 60 * 60 * 1000;
}

// Ofertas únicas a aprovar automaticamente a partir dos candidatos aceitos
// pelo freio (planEnqueue). Já aprovadas/publicadas e rejeitadas ficam fora.
export function planAutoApproval(accepted = []) {
  const byOffer = new Map();
  for (const candidate of accepted) {
    const status = String(candidate.offer_status || '').toUpperCase();
    if (['APPROVED', 'PUBLISHED', 'REJECTED', 'PROVIDER_RESTRICTED', 'DUPLICATE_MERGED'].includes(status)) continue;
    const priority = Math.max(0, Math.min(100, Math.round(Number(candidate.priority) || 0)));
    const current = byOffer.get(candidate.offer_id);
    if (!current || priority > current.priority) byOffer.set(candidate.offer_id, { id: candidate.offer_id, priority });
  }
  return [...byOffer.values()];
}
