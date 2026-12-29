// Evidência de shadow/paridade do ranking (somente leitura).
//
// Confirmado pelo Pikachu em 2026-12-28: reusar lib/ranking-shadow.js e
// lib/ranking-evidence.js, grade de paridade dentro deste script,
// relatório agregado e mascarado por fonte a partir de um snapshot
// exportado. A fonte do snapshot é frente do Pikachu (export sem dado
// sensível quando houver pool real); coleta em shadow é etapa separada
// com confirmação própria — este script não coleta, não enfileira, não
// publica e não escreve em banco nenhum.
//
// Uso:
//   node scripts/ranking-shadow-evidence.mjs [snapshot.json] [--window=2]
// Sem snapshot, roda só a grade de paridade sintética. O snapshot é um
// array JSON de candidatos (ou { candidates: [...] }) já coletados.
// O relatório nunca ecoa título, URL ou preço por oferta: só agregados
// por fonte/destino (score, cobertura, vencedores, pool).
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { rankingShadowRun } from '../lib/ranking-shadow.js';
import { summarizeSelectionBySource } from '../lib/ranking-evidence.js';
import { publicationPriorityDetail } from '../lib/publication-priority.js';

const round2 = n => Math.round(n * 100) / 100;

// Grade de paridade: mesma oferta-base (mesmo núcleo) variando os
// atributos reais de enriquecimento que só algumas fontes reportam
// (rating, vendas, loja oficial, origem). Compara a versão enriquecida
// com a mesma oferta sem nenhum campo de enriquecimento (perfil de
// fonte que não reporta, ex.: Mercado Livre sem discovery). O gap tem
// de ficar dentro do teto de ajuste (+-2) em toda a grade: se passar,
// é viés de fonte, não qualidade da oferta.
export function parityGrid() {
  const radars = [40, 60, 80];
  const ratings = [3, 4, 4.8, 5];
  const sales = [0, 99, 1000, 5000, 50000];
  const officials = [true, false];
  const origins = ['BR', 'CN'];
  const rows = [];
  for (const radar_score of radars) {
    const base = {
      radar_score,
      title: 'Fone Bluetooth Xiaomi Redmi Buds 6',
      current_price: 15000,
      original_price: null,
      discount_percent: 0,
      price_history_count: 0,
    };
    const bare = publicationPriorityDetail({ ...base, rating: null, sales_count: null, raw_data: {} });
    for (const rating of ratings) for (const sales_count of sales)
      for (const official of officials) for (const origin of origins) {
        const enriched = publicationPriorityDetail({
          ...base, rating, sales_count,
          raw_data: {
            isOfficialShop: official ? 'true' : 'false',
            ship_from_country: origin,
          },
        });
        rows.push({
          radar: radar_score, rating, sales: sales_count,
          officialStore: official, origin,
          bareScore: bare.score, enrichedScore: enriched.score,
          gap: round2(enriched.score - bare.score),
          coverage: enriched.coverage,
        });
      }
  }
  const gaps = rows.map(r => r.gap);
  return {
    points: rows.length,
    maxGap: Math.max(...gaps),
    minGap: Math.min(...gaps),
    withinCap: gaps.every(g => Math.abs(g) <= 2),
    // Ponto de referência histórico (matriz 2026-12-28): radar 60,
    // rating 4,8, 5.000 vendas, loja oficial, BR.
    reference: rows.find(r => r.radar === 60 && r.rating === 4.8
      && r.sales === 5000 && r.officialStore && r.origin === 'BR') || null,
    rows,
  };
}

// Relatório agregado e mascarado a partir de candidatos de um snapshot
// exportado. Reusa o shadow seco (vencedores por janela/destino) e o
// resumo de seleção por fonte. Nenhum campo por oferta sai daqui:
// sem título, URL, preço ou id — só contagens e distribuições.
export function shadowEvidenceReport(candidates = [], options = {}) {
  const windowPerDestination = Math.max(1, Math.floor(Number(options.windowPerDestination) || 2));
  const shadow = rankingShadowRun(candidates, { windowPerDestination });
  const winnerKeys = new Set(shadow.winners.map(w => w.offer_id + '|' + w.source));
  const selection = summarizeSelectionBySource(candidates.map((c, i) => ({
    source: c.source,
    score: publicationPriorityDetail(c).score,
    accepted: winnerKeys.has((c.offer_id ?? c.id ?? String(i)) + '|'
      + String(c.source || 'UNKNOWN').toUpperCase()),
  })));
  // Pool viável por destino: candidatos elegíveis do snapshot por
  // destino (sem limiar de qualidade; score nunca rejeita) e se o pool
  // cobre a janela do piloto.
  const poolByDestination = new Map();
  for (const c of candidates) {
    const destination = String(c.group_id ?? 'shadow');
    if (!poolByDestination.has(destination)) poolByDestination.set(destination, { destination, pool: 0, bySource: {} });
    const entry = poolByDestination.get(destination);
    entry.pool++;
    const source = String(c.source || 'UNKNOWN').toUpperCase();
    entry.bySource[source] = (entry.bySource[source] || 0) + 1;
  }
  const destinations = [...poolByDestination.values()]
    .map(d => ({ ...d, coversWindow: d.pool >= windowPerDestination }))
    .sort((a, b) => a.destination.localeCompare(b.destination));
  return {
    mode: 'shadow-evidence-read-only',
    windowPerDestination,
    totalCandidates: shadow.totalCandidates,
    totalWinners: shadow.totalWinners,
    sources: shadow.sources,
    selection: selection.sources,
    destinations,
    parity: (() => { const { rows, ...summary } = parityGrid(); return summary; })(),
  };
}

function main(argv) {
  const windowArg = argv.find(a => a.startsWith('--window='));
  const windowPerDestination = windowArg ? Number(windowArg.slice('--window='.length)) : 2;
  const snapshotPath = argv.find(a => !a.startsWith('--'));
  let candidates = [];
  if (snapshotPath) {
    const parsed = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
    candidates = Array.isArray(parsed) ? parsed : (parsed.candidates || []);
  }
  const report = shadowEvidenceReport(candidates, { windowPerDestination });
  if (!snapshotPath) report.note = 'sem snapshot: só grade de paridade sintética; pool real é frente do Pikachu';
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
