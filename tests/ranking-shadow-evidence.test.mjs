import test from 'node:test';
import assert from 'node:assert/strict';
import { parityGrid, shadowEvidenceReport } from '../scripts/ranking-shadow-evidence.mjs';

// Evidência de shadow/paridade (confirmado pelo Pikachu, 2026-12-28).
// Fixture SINTÉTICA rotulada: nenhum número aqui é dado real. A fonte
// do snapshot real é frente do Pikachu; coleta em shadow é etapa
// separada — nada aqui coleta, enfileira ou publica.

test('grade de paridade: gap enriquecido x sem enriquecimento dentro do teto +-2', () => {
  const grid = parityGrid();
  assert.equal(grid.points, 3 * 4 * 5 * 2 * 2);
  assert.equal(grid.withinCap, true);
  assert.ok(grid.maxGap <= 2, 'maxGap ' + grid.maxGap);
  assert.ok(grid.minGap >= -2, 'minGap ' + grid.minGap);
  // Referência histórica da matriz: Shopee 62,52 x ML 60,52, gap 2,00.
  assert.equal(grid.reference.enrichedScore, 62.52);
  assert.equal(grid.reference.bareScore, 60.52);
  assert.equal(grid.reference.gap, 2);
});

const mk = (source, i, extra) => ({
  offer_id: source + '-' + i, source, group_id: 'g1', category_id: 'c' + (i % 3),
  tier: 0, offerCreatedAt: '2026-12-28T10:00:00Z',
  radar_score: 55 + i, title: 'Fone Bluetooth Xiaomi Redmi Buds ' + i,
  current_price: 15000, price_history_count: 0,
  url: 'https://example.invalid/oferta-' + source + '-' + i,
  ...extra,
});

const fixture = () => [
  ...Array.from({ length: 8 }, (_, i) => mk('SHOPEE', i, {
    original_price: null, rating: 4.8, sales_count: 5000,
    raw_data: { isOfficialShop: 'true', ship_from_country: 'BR' },
  })),
  ...Array.from({ length: 8 }, (_, i) => mk('MERCADOLIVRE', i, {
    original_price: null, rating: null, sales_count: null, raw_data: {},
  })),
  ...Array.from({ length: 8 }, (_, i) => mk('ALIEXPRESS', i, {
    original_price: 30000, rating: 4.8, sales_count: 5000, brand_name: 'Xiaomi',
    raw_data: { ship_from_country: 'CN' },
  })),
  ...Array.from({ length: 8 }, (_, i) => mk('LOMADEE', i, {
    original_price: 30000, rating: null, sales_count: null, raw_data: {},
  })),
];

test('relatório agregado por fonte: medianas, cobertura, pool e mascaramento', () => {
  const report = shadowEvidenceReport(fixture(), { windowPerDestination: 2 });
  assert.equal(report.mode, 'shadow-evidence-read-only');
  assert.equal(report.totalCandidates, 32);
  assert.equal(report.totalWinners, 2);
  const shopee = report.sources.find(s => s.source === 'SHOPEE');
  const ml = report.sources.find(s => s.source === 'MERCADOLIVRE');
  assert.equal(shopee.candidates, 8);
  assert.equal(ml.candidates, 8);
  assert.equal(shopee.coverage.median, 82);
  assert.equal(ml.coverage.median, 29);
  assert.equal(shopee.score.median, 61.07);
  assert.equal(ml.score.median, 59.07);
  assert.ok(Math.abs(shopee.score.median - ml.score.median) <= 2);
  // Pool viável por destino cobre a janela do piloto.
  assert.deepEqual(report.destinations, [{
    destination: 'g1', pool: 32, coversWindow: true,
    bySource: { SHOPEE: 8, MERCADOLIVRE: 8, ALIEXPRESS: 8, LOMADEE: 8 },
  }]);
  // Seleção por fonte reusando ranking-evidence.
  const sel = report.selection.find(s => s.source === 'SHOPEE');
  assert.equal(sel.candidates, 8);
  assert.equal(sel.candidateShare, 0.25);
  // Paridade resumida entra no relatório sem as linhas da grade.
  assert.equal(report.parity.withinCap, true);
  assert.equal(report.parity.reference.gap, 2);
  assert.equal(report.parity.rows, undefined);
  // Mascaramento: nenhum título, URL, preço ou id por oferta no relatório.
  const serialized = JSON.stringify(report);
  assert.doesNotMatch(serialized, /example\.invalid/);
  assert.doesNotMatch(serialized, /Redmi Buds/);
  assert.doesNotMatch(serialized, /15000/);
  assert.doesNotMatch(serialized, /SHOPEE-0/);
});

test('snapshot vazio: relatório zerado, paridade sintética continua', () => {
  const report = shadowEvidenceReport([], { windowPerDestination: 2 });
  assert.equal(report.totalCandidates, 0);
  assert.equal(report.totalWinners, 0);
  assert.deepEqual(report.sources, []);
  assert.deepEqual(report.destinations, []);
  assert.equal(report.parity.withinCap, true);
});
