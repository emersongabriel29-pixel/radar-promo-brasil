// Shadow run do ranking (2026-12-27, gap ML): roda a seleção em modo
// seco sobre candidatos sintéticos/reais já coletados, sem enfileirar,
// aprovar ou enviar nada. Mostra por fonte: cobertura média, distribuição
// de score, vencedores da janela e taxa de aceitação — para provar que o
// piloto mede qualidade da oferta, não a fonte que reporta mais campos.
import { publicationPriorityDetail } from './publication-priority.js';
import { compareQueueCandidates, orderWithSoftDiversity } from './queue-core.js';

const round2 = n => Math.round(n * 100) / 100;
function stats(values) {
  if (!values.length) return { min: null, median: null, max: null, mean: null };
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return {
    min: round2(sorted[0]),
    median: round2(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2),
    max: round2(sorted[sorted.length - 1]),
    mean: round2(values.reduce((a, b) => a + b, 0) / values.length),
  };
}

// candidates: [{ offer_id, source, group_id, category_id, tier,
//   offerCreatedAt, commission_rate, ...campos do publicationPriority }]
// options: { windowPerDestination } janela do piloto (ex.: 2).
export function rankingShadowRun(candidates = [], options = {}) {
  const windowPerDestination = Math.max(1, Math.floor(Number(options.windowPerDestination) || 2));
  const scored = candidates.map((candidate, index) => {
    const detail = publicationPriorityDetail(candidate);
    return {
      ...candidate,
      offer_id: candidate.offer_id ?? candidate.id ?? String(index),
      group_id: candidate.group_id ?? 'shadow',
      source: String(candidate.source || 'UNKNOWN').toUpperCase(),
      tier: candidate.tier ?? 0,
      priority: detail.score,
      coverage: detail.coverage,
      core: detail.core,
      enrichment: detail.enrichment,
      adjustment: detail.adjustment,
      idempotency_key: candidate.idempotency_key || `${candidate.offer_id ?? index}|shadow`,
    };
  });
  const ordered = orderWithSoftDiversity(
    [...scored].sort(compareQueueCandidates), 56,
    { selectionWindowPerDestination: windowPerDestination });
  const destinations = new Set(scored.map(c => c.group_id)).size || 1;
  const winners = ordered.slice(0, windowPerDestination * destinations);
  const winnerIds = new Set(winners.map(c => c.offer_id + '|' + c.group_id));
  const bySource = new Map();
  for (const candidate of scored) {
    if (!bySource.has(candidate.source)) bySource.set(candidate.source, []);
    bySource.get(candidate.source).push(candidate);
  }
  const sources = [...bySource.entries()].map(([source, rows]) => {
    const won = rows.filter(c => winnerIds.has(c.offer_id + '|' + c.group_id)).length;
    return {
      source,
      candidates: rows.length,
      winners: won,
      acceptanceRate: rows.length ? round2(won / rows.length) : 0,
      coverage: stats(rows.map(c => c.coverage)),
      score: stats(rows.map(c => c.priority)),
      core: stats(rows.map(c => c.core)),
      adjustment: stats(rows.map(c => c.adjustment)),
    };
  }).sort((a, b) => a.source.localeCompare(b.source));
  return {
    mode: 'shadow-dry-run',
    windowPerDestination,
    totalCandidates: scored.length,
    totalWinners: winners.length,
    winners: winners.map(c => ({
      offer_id: c.offer_id, source: c.source, score: c.priority,
      sales_count: c.sales_count ?? null,
      coverage: c.coverage, core: c.core, adjustment: c.adjustment,
    })),
    sources,
  };
}
