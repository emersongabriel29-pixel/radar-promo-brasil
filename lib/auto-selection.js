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

// --- J2: envelhecimento do PENDING (anti-starvation, 2026-12-27) ---
// Auditoria J2: PENDING velho sem envelhecimento perdia sempre para oferta
// fresca (desempate por verificação/criação recentes) até expirar em 48h.
// Correção: bônus linear de espera para quem aguarda seleção
// (PENDING/NEEDS_REVIEW), +0,625 ponto/hora desde a criação, teto +30 na
// fronteira das 48h. Não é limiar comercial: ninguém é rejeitado; o bônus
// só ordena a fila de seleção e garante que uma PENDING de prioridade 70
// alcance 100 antes de expirar, vencendo fresca de prioridade menor.
// APPROVED/READY/ARCHIVED não recebem bônus (já passaram da seleção).
export const PENDING_AGING_POINTS_PER_HOUR = 0.625;
export const PENDING_AGING_MAX_POINTS = 30;
export const PENDING_AGING_STATUSES = ['PENDING', 'NEEDS_REVIEW'];

export function pendingAgingBonus({ status, createdAt } = {}, now = new Date()) {
  if (!PENDING_AGING_STATUSES.includes(String(status || '').toUpperCase())) return 0;
  const created = createdAt ? new Date(createdAt).getTime() : NaN;
  if (!Number.isFinite(created)) return 0;
  const ageHours = Math.max(0, (now.getTime() - created) / 3600000);
  return Math.min(PENDING_AGING_MAX_POINTS, ageHours * PENDING_AGING_POINTS_PER_HOUR);
}

export function effectiveSelectionPriority({ priority, status, createdAt } = {}, now = new Date()) {
  const base = Math.max(0, Math.min(100, Number(priority) || 0));
  return base + pendingAgingBonus({ status, createdAt }, now);
}

// Mesmo bônus em SQL para a ordenação do seletor (lib/autopilot.js) bater
// com o JS: prioridade efetiva = base + bônus de espera do PENDING.
export const pendingAgingBonusSql = (alias = 'o') => `(CASE WHEN ${alias}.status IN ('PENDING','NEEDS_REVIEW')
  THEN LEAST(${PENDING_AGING_MAX_POINTS}, GREATEST(0, EXTRACT(EPOCH FROM (now() - ${alias}.created_at)) / 3600) * ${PENDING_AGING_POINTS_PER_HOUR})
  ELSE 0 END)`;

// --- J2: varredura além do corte de 200 (backfill por destino) ---
// O corte de 200/ciclo travava a cabeça: 200 primeiros inelegíveis (sem
// preço oficial fresco) ou roteados só para destino cheio escondiam a
// oferta válida seguinte para sempre. O seletor agora pagina além do corte
// enquanto houver vaga no freio não preenchida e página cheia, até o teto
// de varredura (proteção de quota da hospedagem, não elegibilidade).
export const SELECTION_PAGE_SIZE = 200;
export const SELECTION_MAX_SCAN = 1000;

export function parseSelectionMaxScan(value) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < SELECTION_PAGE_SIZE) return SELECTION_MAX_SCAN;
  return Math.min(2000, n);
}

export function shouldContinueSelectionScan({
  scanned = 0,
  pageFull = false,
  accepted = 0,
  headroom = 0,
  maxScan = SELECTION_MAX_SCAN,
} = {}) {
  if (!pageFull) return false; // última página: não há mais candidatos
  if (scanned >= parseSelectionMaxScan(maxScan)) return false;
  if (headroom <= 0) return false; // freio total cheio: nada a preencher
  return accepted < headroom;
}

// Cabeça travada = varredura esgotou o teto (ou a lista) com vaga no freio
// e candidato bloqueado/inelegível na frente. Vira alerta no retorno do
// autopilot (selectionScan.headBlocked) e log, nunca silêncio.
export function selectionHeadBlocked({
  scanned = 0,
  pageFull = false,
  accepted = 0,
  headroom = 0,
  blockedOrIneligible = 0,
  maxScan = SELECTION_MAX_SCAN,
} = {}) {
  if (headroom <= 0 || accepted >= headroom || blockedOrIneligible <= 0) return false;
  return pageFull && scanned >= parseSelectionMaxScan(maxScan);
}
