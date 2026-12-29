// Unified cross-marketplace publication priority (0-100).
// Scores rank eligible offers; they never reject an offer by quality alone.
// Travas duras (preço oficial <=24h, expiração 48h, link HTTPS, preço > 0)
// são elegibilidade factual fora deste score (lib/autopilot.js,
// lib/offer-flow-policy.js): quem não passa não entra na seleção, e o
// score nunca ressuscita inelegível nem rejeita elegível.
//
// Correção do gap Mercado Livre (decisão de Emerson, 2026-12-27 22:44:
// "ML dentro, corrigir gap antes do go"). Decomposição do gap de 23,01 pts
// (mesma oferta sintética, radar 60): rating 9,43 + loja oficial 6,60 +
// vendas 5,77 + origem BR 1,20 = 23,00. Não era qualidade da oferta: era a
// fonte que reporta rating/vendas/loja/BR ganhando contra a que não
// reporta (ML sem discovery). Neutro fixo (40-55) não resolve: sinal real
// alto sempre vence neutro.
//
// Modelo novo — renormalização por cobertura, sem bônus de neutro:
// - NÚCLEO universal (radar 28, desconto 8, histórico 7, marca 1 = 44):
//   sinais que toda fonte pode fornecer. Renormalizado só sobre os
//   componentes CONHECIDOS; ausente sai do numerador E do denominador.
// - ENRIQUECIMENTO (rating 23, vendas 17, loja oficial 11, Choice 3,
//   origem BR 2 = 56): sinais que só algumas fontes reportam.
//   Renormalizado sobre conhecidos; sem nenhum conhecido, vale o núcleo
//   (sem punição nem bônus).
// - Ajuste de enriquecimento limitado a +-2 pontos sobre o núcleo
//   (10% da diferença, com teto): enriquecimento ordena perto do empate,
//   mas reportar mais campos nunca compra vantagem estrutural entre
//   fontes. Mesma oferta equivalente entre fontes: diferença <= 2.
// - Cobertura = peso conhecido / 100. Ajuste POSITIVO exige cobertura
//   >= 70 (anti-jogo: enriquecimento esparso escolhido a dedo não
//   impulsiona). Ajuste negativo conhecido sempre aplica (teto -2).
// - Piso sem bônus: nada conhecido => 35 (piso do radar), sem neutro
//   inflando. Conhecido-ruim continua abaixo do piso pelo ajuste/núcleo.
// - Comissão peso 0, só ÚLTIMO desempate após score e idade (decisão de
//   Emerson, 2026-12-27 18:54). Na atribuição entre duplicatas do mesmo
//   produto canônico, link com comissão válida continua preferido
//   (lib/canonical-dedup.js) — não promove oferta pior.
// - MAIS VENDIDAS PRIMEIRO (decisão de Emerson, 2026-12-27 22:54: sem
//   limiar fixo de desconto/economia, "sempre chamar primeiro as mais
//   vendidas"): a ORDEM de chamada é lexicográfica — travas duras de
//   elegibilidade, depois vendas, depois este score, idade e comissão
//   só no fim. Vendas desconhecidas valem o neutro histórico (componente
//   40 ≈ 99 vendas), nunca zero: fonte que não reporta vendas (ML,
//   Lomadee) não é enterrada abaixo de venda conhecida baixa, e o gap
//   de score equivalente entre fontes segue <= 2. Sem limiar: venda
//   baixa/desconhecida continua elegível e reranqueia, nunca rejeitada.

export const PUBLICATION_PRIORITY_WEIGHTS = Object.freeze({
  radar: 28,
  rating: 23,
  sales: 17,
  officialStore: 11,
  discount: 8,
  priceHistory: 7,
  choice: 3,
  shipFromBrazil: 2,
  brand: 1,
});

export const PUBLICATION_PRIORITY_CORE = Object.freeze(['radar', 'discount', 'priceHistory', 'brand']);
export const PUBLICATION_PRIORITY_ENRICHMENT = Object.freeze(['rating', 'sales', 'officialStore', 'choice', 'shipFromBrazil']);
export const PUBLICATION_PRIORITY_FLOOR = 35;
export const PUBLICATION_PRIORITY_MIN_COVERAGE_FOR_BOOST = 70;
export const PUBLICATION_PRIORITY_ENRICHMENT_CAP = 2;
export const PUBLICATION_PRIORITY_ENRICHMENT_RATE = 0.10;

// Neutros mantidos só para exibição/compatibilidade de componentes;
// NÃO entram mais no score (ausente = fora da renormalização).
export const PUBLICATION_PRIORITY_NEUTRALS = Object.freeze({
  rating: 55, sales: 40, officialStore: 40, discount: 40,
  priceHistoryEmpty: 25, commission: 40, choice: 40,
  shipFromBrazil: 40, brand: 40,
});

// Valor de ordenação por vendas: conhecido manda pelo número real;
// desconhecido = neutro 40 da escala log (100001^0.4 - 1 ≈ 99).
export const UNKNOWN_SALES_ORDER_VALUE = 99;
export function salesOrderValue(input = {}) {
  const raw = input?.sales_count ?? input?.salesCount ?? input?.shopeeSales;
  if (raw === null || raw === undefined || raw === '') return UNKNOWN_SALES_ORDER_VALUE;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : UNKNOWN_SALES_ORDER_VALUE;
}
// Espelho SQL do salesOrderValue para a descoberta alias `d`.
export const salesOrderSql = (d = 'd') =>
  `COALESCE(${d}.sales_count, ${UNKNOWN_SALES_ORDER_VALUE})`;

const clamp100 = value => Math.max(0, Math.min(100, Number(value) || 0));
const isNullish = value => value === null || value === undefined || value === '';
const BRAND_RE = /(xiaomi|baseus|ugreen|anker|jbl|lenovo|logitech|samsung|motorola|philips|mondial|oster|electrolux|dewalt|bosch|kingston|sandisk|tp-link|redragon)/i;

// Espelho JS exato do SQL abaixo. Retorna valores, conhecidos e cobertura.
export function publicationPriorityDetail(input = {}) {
  const raw = input.raw_data || input.rawData || {};
  const values = {};
  const known = {};

  known.radar = !(isNullish(input.radar_score) && isNullish(input.score));
  values.radar = known.radar ? clamp100(input.radar_score ?? input.score) : PUBLICATION_PRIORITY_FLOOR;

  known.rating = !isNullish(input.rating);
  values.rating = known.rating
    ? clamp100(Number(input.rating) <= 5 ? Number(input.rating) * 20 : Number(input.rating))
    : PUBLICATION_PRIORITY_NEUTRALS.rating;

  known.sales = !isNullish(input.sales_count);
  values.sales = !known.sales ? PUBLICATION_PRIORITY_NEUTRALS.sales
    : Number(input.sales_count) <= 0 ? 0
    : Math.min(100, Math.log(Number(input.sales_count) + 1) / Math.log(100001) * 100);

  const officialPositive = String(raw.isOfficialShop) === 'true'
    || ['mall', 'official', 'official_store', 'loja oficial'].includes(String(raw.shopType || '').toLowerCase())
    || ['mall', 'official', 'official_store'].includes(String(raw.store_type || '').toLowerCase());
  known.officialStore = officialPositive
    || !isNullish(raw.isOfficialShop) || !isNullish(raw.shopType) || !isNullish(raw.store_type);
  values.officialStore = officialPositive ? 100
    : known.officialStore ? 0 : PUBLICATION_PRIORITY_NEUTRALS.officialStore;

  const original = Number(input.original_price);
  const current = Number(input.current_price);
  // Desconto não verificado não pontua (extração #91): preço original
  // marcado como não verificado sai do numerador e do denominador.
  const discountUnverified = input.original_price_verified === false
    || input.originalPriceVerified === false;
  if (discountUnverified) {
    known.discount = false; values.discount = PUBLICATION_PRIORITY_NEUTRALS.discount;
  } else if (Number.isFinite(original) && original > 0 && Number.isFinite(current) && original > current) {
    known.discount = true;
    values.discount = Math.min(100, (original - current) * 100 / original);
  } else if (!isNullish(input.original_price)) {
    known.discount = true; values.discount = 0;
  } else if (Number(input.discount_percent) > 0) {
    known.discount = true; values.discount = clamp100(input.discount_percent);
  } else {
    known.discount = false; values.discount = PUBLICATION_PRIORITY_NEUTRALS.discount;
  }

  const historyCount = Number(input.price_history_count) || 0;
  known.priceHistory = historyCount > 0;
  values.priceHistory = historyCount >= 7 ? 100
    : historyCount >= 3 ? 75
    : historyCount > 0 ? 50
    : PUBLICATION_PRIORITY_NEUTRALS.priceHistoryEmpty;

  let commission;
  if (isNullish(input.commission_rate)) commission = PUBLICATION_PRIORITY_NEUTRALS.commission;
  else commission = clamp100(Number(input.commission_rate) <= 1
    ? Number(input.commission_rate) * 100 : Number(input.commission_rate));
  values.commission = commission;

  const choicePositive = String(raw.isChoice) === 'true'
    || String(raw.is_choice) === 'true'
    || /choice/i.test(String(raw.product_tag || ''));
  known.choice = choicePositive
    || !isNullish(raw.isChoice) || !isNullish(raw.is_choice) || !isNullish(raw.product_tag);
  values.choice = choicePositive ? 100
    : known.choice ? 0 : PUBLICATION_PRIORITY_NEUTRALS.choice;

  const origin = String(raw.ship_from_country || raw.shipFromCountry || raw.origin_country || '').toUpperCase();
  known.shipFromBrazil = Boolean(origin);
  values.shipFromBrazil = ['BR', 'BRA', 'BRASIL', 'BRAZIL'].includes(origin) ? 100
    : origin ? 0 : PUBLICATION_PRIORITY_NEUTRALS.shipFromBrazil;

  const brandName = String(input.brand_name || '').trim();
  const brandTitle = BRAND_RE.test(String(input.title || ''));
  known.brand = Boolean(brandName || brandTitle);
  values.brand = brandName ? 100 : brandTitle ? 75 : PUBLICATION_PRIORITY_NEUTRALS.brand;

  const renormalize = keys => {
    let num = 0, den = 0;
    for (const key of keys) {
      if (!known[key]) continue;
      num += values[key] * PUBLICATION_PRIORITY_WEIGHTS[key];
      den += PUBLICATION_PRIORITY_WEIGHTS[key];
    }
    return { value: den > 0 ? num / den : null, weight: den };
  };
  const corePart = renormalize(PUBLICATION_PRIORITY_CORE);
  const enrichPart = renormalize(PUBLICATION_PRIORITY_ENRICHMENT);
  const core = corePart.value ?? PUBLICATION_PRIORITY_FLOOR;
  const enrichment = enrichPart.value ?? core;
  const coverage = corePart.weight + enrichPart.weight;
  let adjustment = 0;
  if (enrichPart.weight > 0) {
    adjustment = Math.max(-PUBLICATION_PRIORITY_ENRICHMENT_CAP,
      Math.min(PUBLICATION_PRIORITY_ENRICHMENT_CAP,
        (enrichment - core) * PUBLICATION_PRIORITY_ENRICHMENT_RATE));
    if (adjustment > 0 && coverage < PUBLICATION_PRIORITY_MIN_COVERAGE_FOR_BOOST) adjustment = 0;
  }
  const score = Math.round(Math.max(0, Math.min(100, core + adjustment)) * 100) / 100;
  return {
    score, components: values, known, coverage,
    core: Math.round(core * 100) / 100,
    enrichment: Math.round(enrichment * 100) / 100,
    adjustment: Math.round(adjustment * 100) / 100,
    coreWeight: corePart.weight, enrichmentWeight: enrichPart.weight,
  };
}

export function publicationPriorityComponents(input = {}) {
  return publicationPriorityDetail(input).components;
}

export function publicationPriority(input = {}) {
  const detail = publicationPriorityDetail(input);
  return { score: detail.score, components: detail.components, detail };
}

const W = PUBLICATION_PRIORITY_WEIGHTS;

// SQL espelho exato do JS: renormalização núcleo/enriquecimento,
// cobertura, ajuste +-2 com cobertura mínima p/ impulso, piso 35.
export const publicationPrioritySql = (p = 'p', o = 'o', d = 'd', discountVerifiedExpr = null) => {
  const radarKnown = `(COALESCE(${o}.radar_score,${o}.score) IS NOT NULL)`;
  const radarVal = `GREATEST(0,LEAST(100,COALESCE(${o}.radar_score,${o}.score,${PUBLICATION_PRIORITY_FLOOR})))`;
  const ratingKnown = `(${d}.rating IS NOT NULL)`;
  const ratingVal = `(CASE WHEN ${d}.rating <= 5 THEN GREATEST(0,LEAST(100,${d}.rating * 20)) ELSE GREATEST(0,LEAST(100,${d}.rating)) END)`;
  const salesKnown = `(${d}.sales_count IS NOT NULL)`;
  const salesVal = `(CASE WHEN ${d}.sales_count <= 0 THEN 0 ELSE LEAST(100,LN(${d}.sales_count::numeric + 1) / LN(100001::numeric) * 100) END)`;
  const officialPos = `(COALESCE(${d}.raw_data->>'isOfficialShop','')='true' OR lower(COALESCE(${d}.raw_data->>'shopType','')) IN ('mall','official','official_store','loja oficial') OR lower(COALESCE(${d}.raw_data->>'store_type','')) IN ('mall','official','official_store'))`;
  const officialKnown = `(${officialPos} OR ${d}.raw_data->>'isOfficialShop' IS NOT NULL OR ${d}.raw_data->>'shopType' IS NOT NULL OR ${d}.raw_data->>'store_type' IS NOT NULL)`;
  const officialVal = `(CASE WHEN ${officialPos} THEN 100 ELSE 0 END)`;
  const discountKnown = discountVerifiedExpr
    ? `((${o}.original_price IS NOT NULL OR COALESCE(${o}.discount_percent,0) > 0) AND COALESCE(${discountVerifiedExpr}, true))`
    : `(${o}.original_price IS NOT NULL OR COALESCE(${o}.discount_percent,0) > 0)`;
  const discountVal = `(CASE WHEN ${o}.original_price > ${o}.current_price AND ${o}.original_price > 0 THEN LEAST(100,(${o}.original_price-${o}.current_price)::numeric*100/${o}.original_price) WHEN ${o}.original_price IS NULL AND COALESCE(${o}.discount_percent,0) > 0 THEN GREATEST(0,LEAST(100,${o}.discount_percent)) ELSE 0 END)`;
  const historyKnown = `(COALESCE(${o}.price_history_count,0) > 0)`;
  const historyVal = `(CASE WHEN COALESCE(${o}.price_history_count,0)>=7 THEN 100 WHEN COALESCE(${o}.price_history_count,0)>=3 THEN 75 ELSE 50 END)`;
  const choicePos = `(COALESCE(${d}.raw_data->>'isChoice','')='true' OR COALESCE(${d}.raw_data->>'is_choice','')='true' OR lower(COALESCE(${d}.raw_data->>'product_tag','')) LIKE '%choice%')`;
  const choiceKnown = `(${choicePos} OR ${d}.raw_data->>'isChoice' IS NOT NULL OR ${d}.raw_data->>'is_choice' IS NOT NULL OR ${d}.raw_data->>'product_tag' IS NOT NULL)`;
  const choiceVal = `(CASE WHEN ${choicePos} THEN 100 ELSE 0 END)`;
  const originExpr = `upper(COALESCE(${d}.raw_data->>'ship_from_country',${d}.raw_data->>'shipFromCountry',${d}.raw_data->>'origin_country',''))`;
  const brKnown = `(NULLIF(trim(${originExpr}),'') IS NOT NULL)`;
  const brVal = `(CASE WHEN ${originExpr} IN ('BR','BRA','BRASIL','BRAZIL') THEN 100 ELSE 0 END)`;
  const brandTitle = `(${o}.title ~* '(xiaomi|baseus|ugreen|anker|jbl|lenovo|logitech|samsung|motorola|philips|mondial|oster|electrolux|dewalt|bosch|kingston|sandisk|tp-link|redragon)')`;
  const brandKnown = `(NULLIF(trim(COALESCE(${d}.brand_name,'')),'') IS NOT NULL OR ${brandTitle})`;
  const brandVal = `(CASE WHEN NULLIF(trim(COALESCE(${d}.brand_name,'')),'') IS NOT NULL THEN 100 ELSE 75 END)`;
  const part = items => ({
    num: items.map(([known, val, w]) => `(CASE WHEN ${known} THEN ${val} * ${w} ELSE 0 END)`).join(' + '),
    den: items.map(([known, , w]) => `(CASE WHEN ${known} THEN ${w} ELSE 0 END)`).join(' + '),
  });
  const core = part([[radarKnown, radarVal, W.radar], [discountKnown, discountVal, W.discount],
    [historyKnown, historyVal, W.priceHistory], [brandKnown, brandVal, W.brand]]);
  const enrich = part([[ratingKnown, ratingVal, W.rating], [salesKnown, salesVal, W.sales],
    [officialKnown, officialVal, W.officialStore], [choiceKnown, choiceVal, W.choice],
    [brKnown, brVal, W.shipFromBrazil]]);
  const coreVal = `(CASE WHEN (${core.den}) > 0 THEN (${core.num})::numeric / (${core.den}) ELSE ${PUBLICATION_PRIORITY_FLOOR} END)`;
  const enrichVal = `(CASE WHEN (${enrich.den}) > 0 THEN (${enrich.num})::numeric / (${enrich.den}) ELSE ${coreVal} END)`;
  const coverage = `((${core.den}) + (${enrich.den}))`;
  const adjustment = `(CASE WHEN (${enrich.den}) = 0 THEN 0 WHEN ${enrichVal} > ${coreVal} AND ${coverage} < ${PUBLICATION_PRIORITY_MIN_COVERAGE_FOR_BOOST} THEN 0 ELSE GREATEST(-${PUBLICATION_PRIORITY_ENRICHMENT_CAP}, LEAST(${PUBLICATION_PRIORITY_ENRICHMENT_CAP}, (${enrichVal} - ${coreVal}) * ${PUBLICATION_PRIORITY_ENRICHMENT_RATE})) END)`;
  return `(GREATEST(0, LEAST(100, ${coreVal} + ${adjustment})))`;
};
export const discoveryPriorityJoin = (o = 'o', d = 'd') => `LEFT JOIN LATERAL (
  SELECT rating,sales_count,commission_rate,brand_name,raw_data
  FROM affiliate_discovery_items
  WHERE account_id=${o}.account_id AND offer_id=${o}.id
    AND kind='PRODUCT'
  ORDER BY last_seen_at DESC LIMIT 1
) ${d} ON true`;
