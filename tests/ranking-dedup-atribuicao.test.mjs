import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PUBLICATION_PRIORITY_WEIGHTS, PUBLICATION_PRIORITY_NEUTRALS,
  UNKNOWN_SALES_ORDER_VALUE, salesOrderValue, salesOrderSql,
  publicationPriority, publicationPriorityComponents, publicationPrioritySql,
  publicationPriorityDetail,
} from '../lib/publication-priority.js';
import { rankingShadowRun } from '../lib/ranking-shadow.js';
import {
  canonicalProductKey, sameCanonicalProduct, planCanonicalDedup,
  chooseAttributionRepresentative, attributionTier,
} from '../lib/canonical-dedup.js';
import {
  planEnqueue, compareQueueCandidates, orderWithSoftDiversity, diversityCap,
  selectClaimCandidates,
} from '../lib/queue-core.js';
import { summarizeSelectionBySource, selectionEvidenceSql } from '../lib/ranking-evidence.js';

// Frente ranking/dedup/atribuição (2026-12-27). Dados SINTÉTICOS rotulados:
// nenhum número aqui é dado real de produção. Modelo automático mantido:
// sem limiar comercial, sem avaliação humana, ninguém é rejeitado pelo
// ranking ou pelo dedup (duplicata segura um ciclo e reranqueia).

const read = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

test('pesos somam 100 e SQL usa os mesmos pesos/neutros do espelho JS', () => {
  assert.equal(Object.values(PUBLICATION_PRIORITY_WEIGHTS).reduce((a, b) => a + b, 0), 100);
  const sql = publicationPrioritySql('p', 'o', 'd');
  for (const weight of Object.values(PUBLICATION_PRIORITY_WEIGHTS)) {
    assert.match(sql, new RegExp('\\* ' + weight + '\\b'));
  }
  // Renormalização/cobertura/ajuste limitado espelhados no SQL.
  assert.match(sql, /< 70/);
  assert.match(sql, /GREATEST\(-2, LEAST\(2,/);
  // Choice por contagem de SKU não existe mais no SQL.
  assert.doesNotMatch(sql, /_radar_choice_count/);
  assert.match(sql, /isChoice/);
});

test('viés Shopee: desconto ausente (original NULL) é neutro, não 0 punitivo', () => {
  const shopee = publicationPriorityComponents({
    title: 'Fone Bluetooth Xiaomi Redmi Buds 6', current_price: 15000,
    original_price: null, discount_percent: 0,
  });
  assert.equal(shopee.discount, PUBLICATION_PRIORITY_NEUTRALS.discount);
  // Desconto conhecido zero continua 0; conhecido 50% continua 50.
  assert.equal(publicationPriorityComponents({
    current_price: 15000, original_price: 15000,
  }).discount, 0);
  assert.equal(publicationPriorityComponents({
    current_price: 15000, original_price: 30000,
  }).discount, 50);
});

test('viés AliExpress: variantes de SKU não são selo Choice; selo real conta', () => {
  const skuOnly = publicationPriorityComponents({ raw_data: { _radar_choice_count: 12 } });
  const realChoice = publicationPriorityComponents({ raw_data: { isChoice: 'true' } });
  assert.equal(skuOnly.choice, PUBLICATION_PRIORITY_NEUTRALS.choice);
  assert.equal(realChoice.choice, 100);
});

test('viés Lomadee/ML: sem discovery, sinais ausentes são neutros (não ~35 pts a menos)', () => {
  const semDiscovery = publicationPriorityComponents({
    title: 'Fone Bluetooth Xiaomi Redmi Buds 6', current_price: 15000,
    original_price: 30000, rating: null, sales_count: null,
    commission_rate: null, brand_name: null, raw_data: {},
  });
  assert.equal(semDiscovery.rating, 55);
  assert.equal(semDiscovery.sales, 40);
  assert.equal(semDiscovery.officialStore, 40);
  assert.equal(semDiscovery.shipFromBrazil, 40);
  // Conhecido-ruim continua abaixo do neutro.
  const conhecidoRuim = publicationPriorityComponents({
    rating: 1, sales_count: 0, commission_rate: 0,
    raw_data: { ship_from_country: 'CN' },
  });
  assert.equal(conhecidoRuim.rating, 20);
  assert.equal(conhecidoRuim.sales, 0);
  assert.equal(conhecidoRuim.shipFromBrazil, 0);
});

// Exemplos numéricos sintéticos (mesmo produto, radar 60, rating 4.8,
// 5.000 vendas, comissão 8% quando a fonte fornece).
// Gap ML x Shopee decomposto (antes da renormalização): rating 9,43 +
// loja oficial 6,60 + vendas 5,77 + BR 1,20 = 23,01 — fonte, não oferta.
// Depois (núcleo renormalizado + ajuste de enriquecimento teto +-2,
// cobertura >=70 p/ impulso): Shopee 62,52 | Ali SKU 60,92 |
// Ali Choice 60,92 | Lomadee 58,24 | ML 60,52. Gap ML x Shopee = 2,00.
test('exemplos numéricos por fonte depois da renormalização (sintético)', () => {
  const base = {
    radar_score: 60, title: 'Fone Bluetooth Xiaomi Redmi Buds 6',
    current_price: 15000, price_history_count: 0,
  };
  const shopee = publicationPriority({
    ...base, original_price: null, discount_percent: 0, rating: 4.8,
    sales_count: 5000, commission_rate: 8, brand_name: '',
    raw_data: { isOfficialShop: 'true', ship_from_country: 'BR' },
  }).score;
  const aliSku = publicationPriority({
    ...base, original_price: 30000, rating: 4.8, sales_count: 5000,
    commission_rate: 8, brand_name: 'Xiaomi',
    raw_data: { _radar_choice_count: 12, ship_from_country: 'CN' },
  }).score;
  const aliChoice = publicationPriority({
    ...base, original_price: 30000, rating: 4.8, sales_count: 5000,
    commission_rate: 8, brand_name: 'Xiaomi',
    raw_data: { isChoice: 'true', ship_from_country: 'CN' },
  }).score;
  const lomadee = publicationPriority({
    ...base, original_price: 30000, rating: null, sales_count: null,
    commission_rate: null, brand_name: null, raw_data: {},
  }).score;
  const ml = publicationPriority({
    ...base, original_price: null, discount_percent: 0, rating: null,
    sales_count: null, commission_rate: null, brand_name: null, raw_data: {},
  }).score;
  assert.equal(shopee, 62.52);
  assert.equal(aliSku, 60.92);
  assert.equal(aliChoice, 60.92);
  assert.equal(lomadee, 58.24);
  assert.equal(ml, 60.52);
  assert.ok(Math.abs(shopee - ml) <= 2, 'gap equivalente <= 2: ' + (shopee - ml));
  // Piso sem bônus: nada conhecido = 35, sem neutro inflando.
  assert.equal(publicationPriority({
    title: 'Produto generico', current_price: 1000, original_price: null,
  }).score, 35);
});

test('cobertura mínima anti-jogo: enriquecimento esparso não impulsiona', () => {
  // Só rating alto conhecido (cobertura 28+23=51 < 70): ajuste positivo 0.
  const esparso = publicationPriorityDetail({
    radar_score: 60, title: 'Produto generico', current_price: 1000,
    original_price: null, rating: 5,
  });
  assert.equal(esparso.coverage, 51);
  assert.equal(esparso.adjustment, 0);
  assert.equal(esparso.score, 60);
  // Enriquecimento conhecido-ruim penaliza no máximo -2, mesmo esparso.
  const ruim = publicationPriorityDetail({
    radar_score: 60, title: 'Produto generico', current_price: 1000,
    original_price: null, rating: 1, sales_count: 0,
    raw_data: { ship_from_country: 'CN' },
  });
  assert.equal(ruim.adjustment, -2);
  assert.equal(ruim.score, 58);
});

test('shadow run seco: vencedores, cobertura e score por fonte (sintético)', () => {
  const mk = (source, i, extra) => ({
    offer_id: source + '-' + i, source, group_id: 'g1', category_id: 'c' + (i % 3),
    tier: 0, offerCreatedAt: '2026-12-27T10:00:00Z',
    radar_score: 55 + i, title: 'Fone Bluetooth Xiaomi Redmi Buds ' + i,
    current_price: 15000, price_history_count: 0, ...extra,
  });
  const candidates = [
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
  const shadow = rankingShadowRun(candidates, { windowPerDestination: 2 });
  assert.equal(shadow.mode, 'shadow-dry-run');
  assert.equal(shadow.totalCandidates, 32);
  assert.equal(shadow.totalWinners, 2);
  // Diversidade restrição na janela do piloto: vencedores de fontes distintas.
  assert.equal(new Set(shadow.winners.map(w => w.source)).size, 2);
  const ml = shadow.sources.find(s => s.source === 'MERCADOLIVRE');
  const shopee = shadow.sources.find(s => s.source === 'SHOPEE');
  assert.equal(ml.coverage.median, 29);
  assert.equal(shopee.coverage.median, 82);
  // Mesma qualidade de núcleo: medianas a <=2 pts entre fontes.
  assert.ok(Math.abs(shopee.score.median - ml.score.median) <= 2);
});

test('comissão fora do score composto: não muda o score e não promove oferta pior', () => {
  assert.equal(PUBLICATION_PRIORITY_WEIGHTS.commission, undefined);
  assert.doesNotMatch(publicationPrioritySql('p', 'o', 'd'), /commission_rate/);
  const base = {
    radar_score: 60, title: 'Fone Bluetooth Xiaomi Redmi Buds 6',
    current_price: 15000, original_price: null, rating: 4.8, sales_count: 5000,
  };
  assert.equal(publicationPriority({ ...base, commission_rate: 0 }).score,
    publicationPriority({ ...base, commission_rate: 50 }).score);
  // Oferta pior (score menor) com comissão muito maior NÃO passa na frente.
  const piorComComissao = {
    tier: 0, priority: 40, commission_rate: 50,
    offerCreatedAt: '2026-12-26T10:00:00Z', idempotency_key: 'pior',
  };
  const melhorSemComissao = {
    tier: 0, priority: 41, commission_rate: 0,
    offerCreatedAt: '2026-12-27T10:00:00Z', idempotency_key: 'melhor',
  };
  assert.ok(compareQueueCandidates(melhorSemComissao, piorComComissao) < 0);
  const plan = planEnqueue([
    { ...piorComComissao, offer_id: 'pior', group_id: 'g1', source: 'LOMADEE', category_id: 'c1', title: 'Produto pior comissao alta modelo z9' },
    { ...melhorSemComissao, offer_id: 'melhor', group_id: 'g1', source: 'SHOPEE', category_id: 'c2', title: 'Produto melhor sem comissao modelo z8' },
  ], { g1: 55 }, 55, { perDestination: 56, total: 672 });
  assert.deepEqual(plan.accepted.map(x => x.offer_id), ['melhor']);
  // Empate em score E idade: aí sim a comissão desempata (último critério).
  const empatadaA = { tier: 0, priority: 50, commission_rate: 3, offerCreatedAt: '2026-12-27T10:00:00Z', idempotency_key: 'a' };
  const empatadaB = { tier: 0, priority: 50, commission_rate: 9, offerCreatedAt: '2026-12-27T10:00:00Z', idempotency_key: 'b' };
  assert.ok(compareQueueCandidates(empatadaB, empatadaA) < 0);
  // Mas idade vence comissão: mais antiga com comissão menor passa antes.
  const antiga = { ...empatadaA, offerCreatedAt: '2026-12-26T10:00:00Z' };
  assert.ok(compareQueueCandidates(antiga, empatadaB) < 0);
  // Seletor SQL: comissão depois de score/idade, antes do id.
  assert.match(read('lib/autopilot.js'),
    /o\.created_at ASC, d\.commission_rate DESC NULLS LAST, o\.id ASC/);
});

test('dedup entre fontes: Lomadee x Shopee mesma promoção, representante é a fonte oficial com comissão', () => {
  const offers = [
    {
      offer_id: 's1', source: 'SHOPEE', current_price: 14990, commission_rate: 8,
      title: 'Fone Bluetooth Xiaomi Redmi Buds 6 Pro Original Frete Gratis',
      affiliate_url: 'https://s.shopee.com.br/x', sub_ids: ['RADAR', 'geral'],
      price_history_count: 4, fingerprint: 'fp-s1',
    },
    {
      offer_id: 'l1', source: 'LOMADEE', current_price: 15290, commission_rate: 12,
      title: 'Fone de ouvido Bluetooth Xiaomi Redmi Buds 6 Pro',
      affiliate_url: 'https://lomadee.com/y', sub_ids: ['lomadee-sub'],
      price_history_count: 1, fingerprint: 'fp-l1',
    },
  ];
  const plan = planCanonicalDedup(offers);
  assert.deepEqual([...plan.heldOfferIds], ['l1']);
  assert.equal(plan.duplicateGroups.length, 1);
  const group = plan.duplicateGroups[0];
  assert.equal(group.representative.offer_id, 's1'); // oficial+comissão vence comissão maior do agregador
  assert.deepEqual(group.sources.sort(), ['LOMADEE', 'SHOPEE']);
  // Preserva variantes/fontes/links/SubIDs/histórico.
  const lomadeeVariant = group.variants.find(v => v.offer_id === 'l1');
  assert.equal(lomadeeVariant.affiliate_url, 'https://lomadee.com/y');
  assert.deepEqual(lomadeeVariant.sub_ids, ['lomadee-sub']);
  assert.equal(lomadeeVariant.price_history_count, 1);
  assert.equal(lomadeeVariant.commission_rate, 12);
});

test('atribuição: sem comissão na oficial, publica quem tem comissão válida', () => {
  const shopeeSemComissao = {
    offer_id: 's1', source: 'SHOPEE', current_price: 14990, commission_rate: null,
    affiliate_url: 'https://s.shopee.com.br/x',
  };
  const lomadeeComComissao = {
    offer_id: 'l1', source: 'LOMADEE', current_price: 15290, commission_rate: 12,
    affiliate_url: 'https://lomadee.com/y',
  };
  assert.equal(attributionTier(shopeeSemComissao), 2);
  assert.equal(attributionTier(lomadeeComComissao), 1);
  assert.equal(
    chooseAttributionRepresentative([shopeeSemComissao, lomadeeComComissao]).offer_id, 'l1');
});

test('dedup não colapsa variante, geração nem produto diferente; título genérico não dedupa', () => {
  const buds6 = { title: 'Fone Bluetooth Xiaomi Redmi Buds 6 Pro', current_price: 14990 };
  const buds5 = { title: 'Fone Bluetooth Xiaomi Redmi Buds 5 Pro', current_price: 11990 };
  const buds6_256 = { title: 'Fone Bluetooth Xiaomi Redmi Buds 6 Pro 256gb', current_price: 14990 };
  assert.equal(sameCanonicalProduct(buds6, buds5), false);
  assert.equal(sameCanonicalProduct(buds6, buds6_256), false);
  assert.equal(sameCanonicalProduct(
    { title: 'Capa Silicone Samsung Galaxy A54 Transparente' },
    { title: 'Pelicula Vidro Samsung Galaxy A54' }), false);
  assert.equal(canonicalProductKey({ title: 'Produto' }), null);
  // Mesmo produto, preço >15% distante = outra promoção, não duplicata.
  const plan = planCanonicalDedup([
    { offer_id: 'a', source: 'SHOPEE', ...buds6, affiliate_url: 'https://s.shopee.com.br/a' },
    {
      offer_id: 'b', source: 'LOMADEE', affiliate_url: 'https://lomadee.com/b',
      title: 'Fone de ouvido Bluetooth Xiaomi Redmi Buds 6 Pro', current_price: 9990,
    },
  ]);
  assert.equal(plan.heldOfferIds.size, 0);
});

test('planEnqueue: duplicata canônica não publica em destino diferente no mesmo ciclo', () => {
  const candidate = (offer_id, group_id, source, title, extra = {}) => ({
    offer_id, group_id, source, title, category_id: 'c1', priority: 80, tier: 0,
    idempotency_key: offer_id + '|' + group_id,
    offerCreatedAt: '2026-12-27T10:00:00Z', ...extra,
  });
  const plan = planEnqueue([
    candidate('s1', 'geral', 'SHOPEE', 'Fone Bluetooth Xiaomi Redmi Buds 6 Pro',
      { current_price: 14990, commission_rate: 8, affiliate_url: 'https://s.shopee.com.br/x' }),
    candidate('s1', 'tech', 'SHOPEE', 'Fone Bluetooth Xiaomi Redmi Buds 6 Pro',
      { current_price: 14990, commission_rate: 8, affiliate_url: 'https://s.shopee.com.br/x' }),
    candidate('l1', 'ofertas', 'LOMADEE', 'Fone de ouvido Bluetooth Xiaomi Redmi Buds 6 Pro',
      { current_price: 15290, commission_rate: 12, affiliate_url: 'https://lomadee.com/y' }),
  ], {}, 0, { perDestination: 56, total: 672 });
  // Representante vai aos dois destinos (roteamento); duplicata segura.
  assert.deepEqual(plan.accepted.map(x => x.offer_id + '|' + x.group_id).sort(),
    ['s1|geral', 's1|tech']);
  assert.equal(plan.blockedCanonicalDuplicates, 1);
  assert.equal(plan.heldCanonical[0].blockedReason, 'DUPLICATE_CANONICAL_HELD');
  assert.equal(plan.byReason.DUPLICATE_CANONICAL_HELD, 1);
  assert.equal(plan.canonicalDuplicateGroups.length, 1);
});

test('desempate de idade consistente: mais antiga vence (seletor, fila e claim concordam)', () => {
  const old = { tier: 0, priority: 50, offerCreatedAt: '2026-12-26T10:00:00Z', idempotency_key: 'b' };
  const fresh = { tier: 0, priority: 50, offerCreatedAt: '2026-12-27T10:00:00Z', idempotency_key: 'a' };
  assert.ok(compareQueueCandidates(old, fresh) < 0);
  assert.ok(compareQueueCandidates(fresh, old) > 0);
  const autopilot = read('lib/autopilot.js');
  assert.match(autopilot, /o\.created_at ASC, d\.commission_rate DESC NULLS LAST, o\.id ASC/);
});

test('diversidade morde na escala piloto (janela 2/destino) sem travar preenchimento', () => {
  assert.equal(diversityCap(56), 28); // sem janela: metade da profundidade
  assert.equal(diversityCap(56, { selectionWindowPerDestination: 2 }), 1);
  const candidates = Array.from({ length: 16 }, (_, i) => ({
    offer_id: 'o' + i, group_id: 'g1', source: i < 12 ? 'SHOPEE' : 'ALIEXPRESS',
    category_id: 'c' + (i % 4), priority: 100 - i, tier: 0,
    idempotency_key: 'k' + i, offerCreatedAt: '2026-12-27T10:00:00Z',
    title: 'Produto distinto numero ' + i + ' modelo x' + i,
  }));
  const pilot = planEnqueue(candidates, { g1: 0 }, 0,
    { perDestination: 56, total: 672 }, { selectionWindowPerDestination: 2 });
  // Cabeça do piloto (2/dia) não é monopolizada; 2ª passagem preenche tudo.
  assert.deepEqual(pilot.accepted.slice(0, 2).map(x => x.source), ['SHOPEE', 'ALIEXPRESS']);
  assert.equal(pilot.accepted.length, 16);
  const semJanela = planEnqueue(candidates, { g1: 0 }, 0, { perDestination: 56, total: 672 });
  assert.deepEqual(semJanela.accepted.slice(0, 2).map(x => x.source), ['SHOPEE', 'SHOPEE']);
});

test('diversidade enxerga a fila existente (contadores semeados)', () => {
  const ordered = [
    { offer_id: 'a', group_id: 'g1', source: 'SHOPEE', category_id: 'c1' },
    { offer_id: 'b', group_id: 'g1', source: 'ALIEXPRESS', category_id: 'c2' },
  ];
  const diversified = orderWithSoftDiversity(ordered, 56, {
    selectionWindowPerDestination: 2,
    existingByGroupSource: { 'g1|SHOPEE': 5 },
    existingByGroupCategory: {},
  });
  assert.equal(diversified[0].source, 'ALIEXPRESS');
});

test('evidência por fonte: aceitação e distribuição de score (sintético)', () => {
  const rows = [
    ...Array.from({ length: 10 }, (_, i) => ({
      source: 'SHOPEE', priority: 50 + i, accepted: i < 5,
    })),
    ...Array.from({ length: 10 }, (_, i) => ({
      source: 'LOMADEE', priority: 30 + i, accepted: i < 1,
    })),
  ];
  const summary = summarizeSelectionBySource(rows);
  assert.equal(summary.totalCandidates, 20);
  assert.equal(summary.totalAccepted, 6);
  const shopee = summary.sources.find(s => s.source === 'SHOPEE');
  const lomadee = summary.sources.find(s => s.source === 'LOMADEE');
  assert.equal(shopee.acceptanceRate, 0.5);
  assert.equal(lomadee.acceptanceRate, 0.1);
  assert.ok(shopee.representationRatio > 1);
  assert.ok(lomadee.representationRatio < 1);
  assert.equal(shopee.score.median, 54);
  assert.match(selectionEvidenceSql(), /FROM offers o/);
  assert.doesNotMatch(selectionEvidenceSql(), /INSERT|UPDATE|DELETE/i);
});

test('autopilot liga dedup/diversidade sem tocar no modelo automático', () => {
  const autopilot = read('lib/autopilot.js');
  assert.match(autopilot, /queueComposition/);
  assert.match(autopilot, /selectionWindowPerDestination: pilot\.mode === 'pilot' \? pilot\.maxPerDestinationDay : null/);
  assert.match(autopilot, /discovery_commission_rate/);
  assert.match(autopilot, /title: offer\.title, current_price: offer\.current_price/);
  assert.match(autopilot, /blockedCanonicalDuplicates/);
});

// Mais vendidas primeiro (Emerson, 2026-12-27 22:54): sem limiar fixo de
// desconto/economia; ordem de chamada = travas duras (tier), vendas,
// score, idade, comissão só no fim. Desconhecido = neutro 99, nunca 0.
test('mais vendidas primeiro: venda conhecida manda sobre score e comissão', () => {
  const maisVendida = { tier: 0, priority: 40, sales_count: 5000, commission_rate: 0,
    offerCreatedAt: '2026-12-27T10:00:00Z', idempotency_key: 'mv' };
  const melhorScore = { tier: 0, priority: 95, sales_count: 100, commission_rate: 50,
    offerCreatedAt: '2026-12-26T10:00:00Z', idempotency_key: 'ms' };
  assert.ok(compareQueueCandidates(maisVendida, melhorScore) < 0);
  // Trava dura (tier sem preço oficial fresco) continua antes de vendas.
  const inelegivel = { ...maisVendida, tier: 1, sales_count: 999999 };
  assert.ok(compareQueueCandidates(melhorScore, inelegivel) < 0);
  // Sem limiar: venda baixa continua na fila, só depois na ordem.
  const plan = planEnqueue([
    { ...melhorScore, offer_id: 'ms', group_id: 'g1', source: 'SHOPEE', category_id: 'c1', title: 'Produto score alto modelo a1' },
    { ...maisVendida, offer_id: 'mv', group_id: 'g1', source: 'ALIEXPRESS', category_id: 'c2', title: 'Produto mais vendido modelo a2' },
    { tier: 0, priority: 99, sales_count: 1, commission_rate: 50, offer_id: 'baixa', group_id: 'g1',
      source: 'LOMADEE', category_id: 'c3', title: 'Produto venda baixa modelo a3',
      offerCreatedAt: '2026-12-27T10:00:00Z', idempotency_key: 'baixa' },
  ], {}, 0, { perDestination: 56, total: 672 });
  assert.deepEqual(plan.accepted.map(x => x.offer_id), ['mv', 'ms', 'baixa']);
});

test('vendas desconhecidas = neutro 99: ML não é enterrado nem ganha de best-seller', () => {
  assert.equal(UNKNOWN_SALES_ORDER_VALUE, 99);
  assert.equal(salesOrderValue({ sales_count: null }), 99);
  assert.equal(salesOrderValue({}), 99);
  assert.equal(salesOrderValue({ sales_count: 0 }), 0);
  assert.equal(salesOrderSql('d'), 'COALESCE(d.sales_count, 99)');
  const mlSemVendas = { tier: 0, priority: 60.52, sales_count: null,
    offerCreatedAt: '2026-12-27T10:00:00Z', idempotency_key: 'ml' };
  const vendaBaixa = { tier: 0, priority: 90, sales_count: 10,
    offerCreatedAt: '2026-12-26T10:00:00Z', idempotency_key: 'vb' };
  const bestSeller = { tier: 0, priority: 40, sales_count: 5000,
    offerCreatedAt: '2026-12-27T10:00:00Z', idempotency_key: 'bs' };
  assert.ok(compareQueueCandidates(mlSemVendas, vendaBaixa) < 0);
  assert.ok(compareQueueCandidates(bestSeller, mlSemVendas) < 0);
  // Gap de score equivalente segue <= 2 (ordem muda, score não).
  const base = { radar_score: 60, title: 'Fone Bluetooth Xiaomi Redmi Buds 6',
    current_price: 15000, price_history_count: 0, original_price: null, discount_percent: 0 };
  const shopee = publicationPriority({ ...base, rating: 4.8, sales_count: 5000,
    raw_data: { isOfficialShop: 'true', ship_from_country: 'BR' } }).score;
  const ml = publicationPriority({ ...base, rating: null, sales_count: null, raw_data: {} }).score;
  assert.ok(Math.abs(shopee - ml) <= 2);
});

test('claim e seletor SQL chamam mais vendidas primeiro, comissão no fim', () => {
  const rows = [
    { id: 'a', priority: 95, sales_count: 10, commission_rate: 50, createdAt: '2026-12-26T10:00:00Z' },
    { id: 'b', priority: 40, sales_count: 5000, commission_rate: 0, createdAt: '2026-12-27T10:00:00Z' },
    { id: 'c', priority: 60, sales_count: null, commission_rate: 9, createdAt: '2026-12-27T10:00:00Z' },
  ];
  assert.deepEqual(selectClaimCandidates(rows, 3).map(x => x.id), ['b', 'c', 'a']);
  for (const file of ['lib/autopilot.js', 'api/jobs/telegram.js',
    'api/jobs/whatsapp-channel.js', 'api/n8n/bridge.js', 'api/jobs/hourly.js']) {
    assert.match(read(file), /salesOrderSql\('d'\)/, file);
  }
  assert.match(read('lib/autopilot.js'),
    /ORDER BY \$\{salesOrderSql\('d'\)\} DESC, \(\$\{publicationPrioritySql/);
  assert.match(read('lib/autopilot.js'), /sales_count: offer\.discovery_sales_count/);
});
