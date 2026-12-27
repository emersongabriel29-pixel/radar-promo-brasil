// Evidência de seleção por fonte (frente ranking/dedup/atribuição,
// 2026-12-27): taxa de aceitação e distribuição de score por fonte, só
// leitura. Não inventa dado: resume as linhas que recebe (candidatos de
// um ciclo, ou linhas da consulta de evidência abaixo). Serve para
// enxergar viés entre fontes (ex.: uma fonte com 30% dos candidatos e
// 5% dos aceitos) sem criar limiar comercial — é relatório, não gate.

import { publicationPrioritySql, discoveryPriorityJoin } from './publication-priority.js';

const percentile = (sorted, q) => {
  if (!sorted.length) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[index];
};

const round2 = value => (value === null || value === undefined
  ? null : Math.round(value * 100) / 100);

// rows: [{ source, priority|score, accepted|queued|selected }]
// accepted ausente = linha só de score (aceitação não é calculada).
export function summarizeSelectionBySource(rows = []) {
  const bySource = new Map();
  let totalCandidates = 0;
  let totalAccepted = 0;
  let acceptanceKnown = false;
  for (const row of rows) {
    const source = String(row.source || 'UNKNOWN').toUpperCase();
    if (!bySource.has(source)) bySource.set(source, { source, candidates: 0, accepted: 0, scores: [] });
    const entry = bySource.get(source);
    entry.candidates++;
    totalCandidates++;
    const accepted = row.accepted ?? row.queued ?? row.selected;
    if (accepted !== undefined && accepted !== null) {
      acceptanceKnown = true;
      if (accepted === true || accepted === 1 || accepted === 't') {
        entry.accepted++;
        totalAccepted++;
      }
    }
    const score = Number(row.priority ?? row.score ?? row.publication_priority);
    if (Number.isFinite(score)) entry.scores.push(score);
  }
  const sources = [...bySource.values()].map(entry => {
    const sorted = [...entry.scores].sort((a, b) => a - b);
    const mean = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : null;
    return {
      source: entry.source,
      candidates: entry.candidates,
      candidateShare: totalCandidates ? round2(entry.candidates / totalCandidates) : null,
      accepted: acceptanceKnown ? entry.accepted : null,
      acceptanceRate: acceptanceKnown && entry.candidates
        ? round2(entry.accepted / entry.candidates) : null,
      acceptedShare: acceptanceKnown && totalAccepted
        ? round2(entry.accepted / totalAccepted) : null,
      // >1 = fonte sobrerrepresentada entre aceitos vs candidatos;
      // <1 = sub-representada (investigar viés de sinal ausente).
      representationRatio: acceptanceKnown && totalAccepted && totalCandidates && entry.candidates
        ? round2((entry.accepted / totalAccepted) / (entry.candidates / totalCandidates))
        : null,
      score: {
        n: sorted.length,
        min: round2(sorted[0] ?? null),
        p25: round2(percentile(sorted, 0.25)),
        median: round2(percentile(sorted, 0.5)),
        mean: round2(mean),
        p75: round2(percentile(sorted, 0.75)),
        max: round2(sorted[sorted.length - 1] ?? null),
      },
    };
  }).sort((a, b) => b.candidates - a.candidates || a.source.localeCompare(b.source));
  return {
    totalCandidates,
    totalAccepted: acceptanceKnown ? totalAccepted : null,
    overallAcceptanceRate: acceptanceKnown && totalCandidates
      ? round2(totalAccepted / totalCandidates) : null,
    sources,
  };
}

// Consulta de evidência somente leitura (não executada aqui): prioridade
// atual de cada oferta elegível + se já entrou em publicação. Rodar com
// account_id parametrizado e resumir com summarizeSelectionBySource.
export const selectionEvidenceSql = () => `
  SELECT o.source,
         ${publicationPrioritySql('p', 'o', 'd')} AS priority,
         EXISTS(SELECT 1 FROM publications pub
                WHERE pub.account_id = o.account_id AND pub.offer_id = o.id) AS accepted
  FROM offers o
  ${discoveryPriorityJoin('o', 'd')}
  WHERE o.account_id = $1
    AND o.status IN ('PENDING','NEEDS_REVIEW','APPROVED','READY','PUBLISHED')
    AND o.current_price > 0
  ORDER BY o.source, priority DESC`;
