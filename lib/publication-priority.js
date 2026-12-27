// Unified cross-marketplace publication priority (0-100).
// Scores rank eligible offers; they never reject an offer by quality alone.
// No commercial threshold exists here (AGENTS.md): every component only
// orders the automatic selection queue.
//
// Correção de viés entre fontes (2026-12-27, frente ranking/dedup):
// ANTES, sinal ausente valia 0 na maioria dos componentes, então a fonte
// que não fornece o campo era punida como se o sinal fosse ruim:
// - Shopee grava original_price=NULL/discount_percent=0 por desenho
//   (não fabrica preço original): desconto valia 0 sempre (-12 pts).
// - AliExpress ganhava os 3 pts de "Choice" por ter variantes de SKU
//   (_radar_choice_count = contagem de SKUs, não o selo Choice).
// - Lomadee/Mercado Livre sem linha de discovery (rating/vendas/loja/
//   comissão/Choice/BR/marca ausentes) perdiam até ~35 pts para uma
//   oferta equivalente com discovery completa.
// - Desconto e histórico contavam duas vezes: dentro do radar_score
//   (lib/radar.js: desconto até ~20, histórico até 8) e de novo como
//   componentes próprios (12 + 10).
// AGORA: ausente = neutro (não punitivo), conhecido-ruim continua baixo,
// Choice só com sinal real do selo, e os pesos foram rebalanceados para
// desconto/histórico não contarem dobrado. Pesos somam 100.
//
// Pesos antes -> depois:
//   radar 25 -> 28 | rating 20 -> 23 | vendas 12 -> 17 | loja oficial 10 -> 11
//   desconto 12 -> 8 | histórico 10 -> 7 | comissão 5 -> 0 | Choice 3 |
//   origem BR 2 | marca 1                              (soma = 100)
//
// Decisão de Emerson (2026-12-27 18:54): comissão NÃO promove oferta pior.
// Ela saiu do score composto (os 5% foram redistribuídos proporcionalmente
// entre os demais componentes, arredondados para inteiros) e entra só como
// ÚLTIMO desempate, depois de score e idade (lib/queue-core.js
// compareQueueCandidates e ORDER BY do seletor em lib/autopilot.js).
// Na atribuição entre duplicatas do MESMO produto canônico, o link com
// comissão válida continua preferido (lib/canonical-dedup.js) — isso não
// promove oferta pior, só escolhe o link da mesma promoção.
// Neutros (sinal ausente): rating 55, vendas 40, loja 40, desconto 40,
// histórico 25 (0 registros), Choice 40, BR 40, marca 40.
// (comissão não tem neutro porque não pontua mais: só desempata.)
// Piso tudo-ausente: antes 21,75; depois 41,00 (meio da escala, sem
// punir a fonte que não fornece o campo). Conhecido-ruim (rating 0,
// vendas 0 conhecidas, desconto 0 conhecido, comissão 0, origem
// estrangeira conhecida) continua abaixo do neutro: ~16,6 no piso.

export const PUBLICATION_PRIORITY_WEIGHTS = Object.freeze({
  radar: 28,
  rating: 23,
  sales: 17,
  officialStore: 11,
  discount: 8,
  priceHistory: 7,
  // commission: fora do composto por decisão de Emerson (2026-12-27);
  // só desempate final após score/idade. Peso 0 documentado.
  choice: 3,
  shipFromBrazil: 2,
  brand: 1,
});

export const PUBLICATION_PRIORITY_NEUTRALS = Object.freeze({
  rating: 55,
  sales: 40,
  officialStore: 40,
  discount: 40,
  priceHistoryEmpty: 25,
  commission: 40,
  choice: 40,
  shipFromBrazil: 40,
  brand: 40,
});

const clamp100 = value => Math.max(0, Math.min(100, Number(value) || 0));
const isNullish = value => value === null || value === undefined || value === '';

// Espelho JS exato do SQL abaixo, para testes, evidência e exemplos
// numéricos por fonte sem depender do banco. Entrada = campos reais:
// offers (radar_score/score, original_price, current_price,
// discount_percent, price_history_count, title) + discovery (rating,
// sales_count, commission_rate, brand_name, raw_data).
export function publicationPriorityComponents(input = {}) {
  const raw = input.raw_data || input.rawData || {};
  const radar = clamp100(isNullish(input.radar_score) && isNullish(input.score)
    ? 35 : (input.radar_score ?? input.score));

  let rating;
  if (isNullish(input.rating)) rating = PUBLICATION_PRIORITY_NEUTRALS.rating;
  else rating = clamp100(Number(input.rating) <= 5 ? Number(input.rating) * 20 : Number(input.rating));

  let sales;
  if (isNullish(input.sales_count)) sales = PUBLICATION_PRIORITY_NEUTRALS.sales;
  else if (Number(input.sales_count) <= 0) sales = 0;
  else sales = Math.min(100, Math.log(Number(input.sales_count) + 1) / Math.log(100001) * 100);

  const officialStore = (String(raw.isOfficialShop) === 'true'
    || ['mall', 'official', 'official_store', 'loja oficial'].includes(String(raw.shopType || '').toLowerCase())
    || ['mall', 'official', 'official_store'].includes(String(raw.store_type || '').toLowerCase()))
    ? 100 : PUBLICATION_PRIORITY_NEUTRALS.officialStore;

  let discount;
  const original = Number(input.original_price);
  const current = Number(input.current_price);
  if (Number.isFinite(original) && original > 0 && Number.isFinite(current) && original > current) {
    discount = Math.min(100, (original - current) * 100 / original);
  } else if (isNullish(input.original_price) && Number(input.discount_percent) > 0) {
    discount = clamp100(input.discount_percent);
  } else if (isNullish(input.original_price)) {
    // Desconto desconhecido (ex.: Shopee por desenho) = neutro, não 0.
    discount = PUBLICATION_PRIORITY_NEUTRALS.discount;
  } else {
    discount = 0; // preço original conhecido sem desconto
  }

  const historyCount = Number(input.price_history_count) || 0;
  const priceHistory = historyCount >= 7 ? 100
    : historyCount >= 3 ? 75
      : historyCount > 0 ? 50
        : PUBLICATION_PRIORITY_NEUTRALS.priceHistoryEmpty;

  let commission;
  if (isNullish(input.commission_rate)) commission = PUBLICATION_PRIORITY_NEUTRALS.commission;
  else commission = clamp100(Number(input.commission_rate) <= 1
    ? Number(input.commission_rate) * 100 : Number(input.commission_rate));

  // Choice só com sinal real do selo. _radar_choice_count é contagem de
  // variantes de SKU (api/jobs/aliexpress.js) e NÃO conta mais.
  const choice = (String(raw.isChoice) === 'true'
    || String(raw.is_choice) === 'true'
    || /choice/i.test(String(raw.product_tag || '')))
    ? 100 : PUBLICATION_PRIORITY_NEUTRALS.choice;

  const origin = String(raw.ship_from_country || raw.shipFromCountry || raw.origin_country || '').toUpperCase();
  const shipFromBrazil = ['BR', 'BRA', 'BRASIL', 'BRAZIL'].includes(origin)
    ? 100
    : origin ? 0 : PUBLICATION_PRIORITY_NEUTRALS.shipFromBrazil;

  const brand = String(input.brand_name || '').trim()
    ? 100
    : /(xiaomi|baseus|ugreen|anker|jbl|lenovo|logitech|samsung|motorola|philips|mondial|oster|electrolux|dewalt|bosch|kingston|sandisk|tp-link|redragon)/i
      .test(String(input.title || ''))
      ? 75 : PUBLICATION_PRIORITY_NEUTRALS.brand;

  return { radar, rating, sales, officialStore, discount, priceHistory, commission, choice, shipFromBrazil, brand };
}

export function publicationPriority(input = {}) {
  const components = publicationPriorityComponents(input);
  const total = Object.entries(PUBLICATION_PRIORITY_WEIGHTS)
    .reduce((sum, [key, weight]) => sum + components[key] * weight / 100, 0);
  return { score: Math.round(total * 100) / 100, components };
}

const W = PUBLICATION_PRIORITY_WEIGHTS;
const N = PUBLICATION_PRIORITY_NEUTRALS;

export const publicationPrioritySql = (p = 'p', o = 'o', d = 'd') => `(
  COALESCE(${o}.radar_score,${o}.score,35)::numeric * ${(W.radar / 100).toFixed(2)}
  + (CASE WHEN ${d}.rating IS NULL THEN ${N.rating}
      WHEN ${d}.rating <= 5 THEN GREATEST(0,LEAST(100,${d}.rating * 20))
      ELSE GREATEST(0,LEAST(100,${d}.rating)) END) * ${(W.rating / 100).toFixed(2)}
  + (CASE WHEN ${d}.sales_count IS NULL THEN ${N.sales}
      WHEN ${d}.sales_count <= 0 THEN 0
      ELSE LEAST(100,LN(${d}.sales_count::numeric + 1) / LN(100001::numeric) * 100) END) * ${(W.sales / 100).toFixed(2)}
  + (CASE WHEN COALESCE(${d}.raw_data->>'isOfficialShop','')='true'
      OR lower(COALESCE(${d}.raw_data->>'shopType','')) IN ('mall','official','official_store','loja oficial')
      OR lower(COALESCE(${d}.raw_data->>'store_type','')) IN ('mall','official','official_store') THEN 100 ELSE ${N.officialStore} END) * ${(W.officialStore / 100).toFixed(2)}
  + (CASE WHEN ${o}.original_price > ${o}.current_price AND ${o}.original_price > 0
      THEN LEAST(100,(${o}.original_price-${o}.current_price)::numeric*100/${o}.original_price)
      WHEN ${o}.original_price IS NULL AND COALESCE(${o}.discount_percent,0) > 0
      THEN GREATEST(0,LEAST(100,${o}.discount_percent))
      WHEN ${o}.original_price IS NULL THEN ${N.discount}
      ELSE 0 END) * ${(W.discount / 100).toFixed(2)}
  + (CASE WHEN COALESCE(${o}.price_history_count,0)>=7 THEN 100
      WHEN COALESCE(${o}.price_history_count,0)>=3 THEN 75
      WHEN COALESCE(${o}.price_history_count,0)>0 THEN 50 ELSE ${N.priceHistoryEmpty} END) * ${(W.priceHistory / 100).toFixed(2)}
  + (CASE WHEN COALESCE(${d}.raw_data->>'isChoice','')='true'
      OR COALESCE(${d}.raw_data->>'is_choice','')='true'
      OR lower(COALESCE(${d}.raw_data->>'product_tag','')) LIKE '%choice%' THEN 100 ELSE ${N.choice} END) * ${(W.choice / 100).toFixed(2)}
  + (CASE WHEN NULLIF(trim(COALESCE(${d}.brand_name,'')),'') IS NOT NULL THEN 100
      WHEN ${o}.title ~* '(xiaomi|baseus|ugreen|anker|jbl|lenovo|logitech|samsung|motorola|philips|mondial|oster|electrolux|dewalt|bosch|kingston|sandisk|tp-link|redragon)' THEN 75 ELSE ${N.brand} END) * ${(W.brand / 100).toFixed(2)}
  + (CASE WHEN upper(COALESCE(${d}.raw_data->>'ship_from_country',${d}.raw_data->>'shipFromCountry',${d}.raw_data->>'origin_country','')) IN ('BR','BRA','BRASIL','BRAZIL') THEN 100
      WHEN NULLIF(trim(COALESCE(${d}.raw_data->>'ship_from_country',${d}.raw_data->>'shipFromCountry',${d}.raw_data->>'origin_country','')),'') IS NOT NULL THEN 0
      ELSE ${N.shipFromBrazil} END) * ${(W.shipFromBrazil / 100).toFixed(2)}
)`;
export const discoveryPriorityJoin = (o = 'o', d = 'd') => `LEFT JOIN LATERAL (
  SELECT rating,sales_count,commission_rate,brand_name,raw_data
  FROM affiliate_discovery_items
  WHERE account_id=${o}.account_id AND offer_id=${o}.id
    AND kind='PRODUCT'
  ORDER BY last_seen_at DESC LIMIT 1
) ${d} ON true`;
