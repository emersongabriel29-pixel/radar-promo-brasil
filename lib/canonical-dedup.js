// Dedup entre fontes por produto canônico + atribuição de afiliado
// (frente ranking/dedup/atribuição, 2026-12-27; modelo automático de
// Emerson: sem avaliação humana, sem limiar comercial, nenhuma oferta sai).
//
// Problema: a mesma promoção pode entrar por duas fontes (ex.: Lomadee
// trazendo o mesmo produto da Shopee/AliExpress com outro link e outra
// comissão) e publicar duplicada em destinos diferentes no mesmo ciclo.
// O fingerprint existente (lib/automation.js) inclui a fonte e o vendedor,
// então nunca colapsa entre fontes — de propósito, para não suprimir
// oferta de outra loja na ingestão. Aqui o dedup é só na SELEÇÃO do ciclo:
// nada é apagado nem mesclado no banco; a variante não escolhida fica
// PENDING, reranqueia no ciclo seguinte e todos os dados (variantes,
// fontes, links, SubIDs, histórico) são preservados no grupo canônico.
//
// Chave canônica a partir dos campos reais da oferta (offers.title,
// offers.current_price/original_price, affiliate_discovery_items.brand_name
// quando presente): marca + tokens de modelo + tokens significativos do
// título + discriminadores de variante (capacidade/tamanho/voltagem/kit).
// Preço NÃO entra na chave exata (a mesma promoção difere centavos entre
// fontes); ele entra como tolerância de agrupamento: mesmo produto com
// preço >15% distante é outra promoção (outro cluster), não duplicata.
// Sem sinal suficiente (título genérico curto, sem modelo e <3 tokens
// significativos) não há dedup: chave única por oferta — falso positivo
// que suprime oferta legítima é pior que duplicata ocasional.
//
// Atribuição: entre as variantes do mesmo cluster, o link que publica é o
// de comissão válida da fonte oficial (marketplace direto). Ordem:
// 1) fonte oficial + comissão válida (>0) e link https;
// 2) qualquer fonte com comissão válida e link https;
// 3) fonte oficial com link https;
// 4) qualquer link https. Dentro do tier: maior comissão, menor preço
// (consumidor), maior prioridade do ranking, oferta mais antiga.
// Comissão ausente nunca elimina a oferta (sem limiar comercial).

export const OFFICIAL_MARKETPLACE_SOURCES = Object.freeze([
  'SHOPEE', 'ALIEXPRESS', 'MERCADOLIVRE', 'MERCADO_LIVRE', 'AMAZON',
  'MAGALU', 'SHEIN', 'TEMU',
]);
export const AGGREGATOR_SOURCES = Object.freeze([
  'LOMADEE', 'AWIN', 'ADMITAD', 'RAKUTEN', 'AFILIMAX',
]);

// Tolerância de preço do mesmo cluster promocional (razão max/min).
export const CANONICAL_PRICE_TOLERANCE = 1.15;

const KNOWN_BRANDS = [
  'xiaomi', 'redmi', 'poco', 'samsung', 'motorola', 'apple', 'iphone',
  'baseus', 'ugreen', 'anker', 'jbl', 'lenovo', 'logitech', 'philips',
  'mondial', 'oster', 'electrolux', 'brastemp', 'consul', 'dewalt',
  'bosch', 'makita', 'kingston', 'sandisk', 'tp-link', 'tplink',
  'redragon', 'multilaser', 'positivo', 'dell', 'hp', 'asus', 'acer',
  'sony', 'lg', 'tcl', 'aoc', 'intelbras', 'elgin', 'britania',
  'cadence', 'arcor', 'nivea', 'loreal', 'pampers', 'huggies',
];

// Ruído de título de marketplace que não identifica produto.
const NOISE_TOKENS = new Set([
  'oferta', 'ofertas', 'promocao', 'promo', 'desconto', 'frete', 'gratis',
  'original', 'novo', 'nova', 'lacrado', 'lacrada', 'garantia', 'envio',
  'imediato', 'pronta', 'entrega', 'brasil', 'nacional', 'importado',
  'melhor', 'preco', 'barato', 'imperdivel', 'exclusivo', 'premium',
  'qualidade', 'top', 'kit', 'combo', 'conjunto', 'unidade', 'unidades',
  'peca', 'pecas', 'produto', 'item', 'loja', 'oficial', 'choice',
  'shopee', 'aliexpress', 'mercado', 'livre', 'amazon', 'magalu',
  'lomadee', 'venda', 'compre', 'aproveite', 'ultimas', 'estoque',
]);

const STOP_TOKENS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'para', 'com', 'sem', 'em', 'no', 'na',
  'nos', 'nas', 'e', 'ou', 'a', 'o', 'as', 'os', 'um', 'uma', 'por', 'ao',
  'aos', 'seu', 'sua', 'mais', 'muito', 'tipo', 'modelo', 'versao',
]);

export function normalizeTitleTokens(title) {
  const text = String(title || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/(\d+)\s*(gb|tb|mb|ml|l|kg|g|w|v|mah|pol|polegadas|cm|mm)\b/g, '$1$2')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const tokens = text ? text.split(/\s+/) : [];
  // "buds 6" / "iphone 15": número solto cola na palavra anterior e vira
  // token de modelo (buds6, iphone15), distinguindo gerações.
  const merged = [];
  for (const token of tokens) {
    if (/^\d{1,3}$/.test(token) && merged.length && /^[a-z]{3,}$/.test(merged[merged.length - 1])) {
      merged[merged.length - 1] += token;
    } else merged.push(token);
  }
  return merged;
}

// Discriminadores de variante: mudar um destes é outra variante legítima
// (128gb ≠ 256gb, 110v ≠ 220v, 500ml ≠ 1l) e nunca pode ser colapsado.
const VARIANT_TOKEN = /^(\d+(?:gb|tb|mb|ml|l|kg|mah|w|v|pol|cm|mm)|\d+g|\d+x|p|m|g|gg|xg|pp)$/;

export function extractCanonicalIdentity(offer = {}) {
  const tokens = normalizeTitleTokens(offer.title);
  const brandField = normalizeTitleTokens(offer.brand_name || offer.brandName || offer.brand || '')
    .filter(t => !STOP_TOKENS.has(t))[0] || '';
  const brand = brandField || KNOWN_BRANDS.find(b => tokens.includes(b.replace('-', '')) || tokens.includes(b)) || '';
  const variantTokens = [...new Set(tokens.filter(t => VARIANT_TOKEN.test(t)))].sort();
  // Modelo: token alfanumérico com letra+dígito (a54, 13t, wh1000xm5, g84)
  // que não é só medida de variante.
  const modelTokens = [...new Set(tokens.filter(t =>
    /[a-z]/.test(t) && /\d/.test(t) && !VARIANT_TOKEN.test(t) && t.length >= 2))].sort();
  const coreTokens = [...new Set(tokens.filter(t =>
    t.length >= 3 && !STOP_TOKENS.has(t) && !NOISE_TOKENS.has(t)
    && !VARIANT_TOKEN.test(t) && !/^\d+$/.test(t)))].sort();
  return { brand, modelTokens, variantTokens, coreTokens };
}

// Chave canônica ou null quando o sinal é insuficiente para dedup seguro.
export function canonicalProductKey(offer = {}) {
  const { brand, modelTokens, variantTokens, coreTokens } = extractCanonicalIdentity(offer);
  const significant = coreTokens.filter(t => t !== brand);
  if (!modelTokens.length && significant.length < 3) return null;
  if (significant.length < 2) return null;
  return [
    brand || 'sem-marca',
    modelTokens.join('+') || 'sem-modelo',
    significant.join(' '),
    variantTokens.join('+') || 'sem-variante',
  ].join('|');
}

const priceOf = offer => {
  const n = Number(offer.current_price ?? offer.currentPrice ?? offer.price_cents ?? offer.price);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const commissionOf = offer => {
  const raw = offer.commission_rate ?? offer.commissionRate ?? offer.commission_percent ?? offer.commission;
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n <= 1 ? n * 100 : n; // fração (0.08) ou percentual (8)
};

export function isOfficialSource(source) {
  return OFFICIAL_MARKETPLACE_SOURCES.includes(String(source || '').toUpperCase());
}

// Tier de atribuição (menor = preferido). Ver cabeçalho.
export function attributionTier(offer = {}) {
  const hasLink = /^https:\/\//i.test(String(offer.affiliate_url || offer.affiliateUrl || ''));
  const hasCommission = commissionOf(offer) !== null;
  const official = isOfficialSource(offer.source);
  if (official && hasCommission && hasLink) return 0;
  if (hasCommission && hasLink) return 1;
  if (official && hasLink) return 2;
  if (hasLink) return 3;
  return 4;
}

const timeOf = value => {
  const t = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER;
};

// Escolhe a variante que publica (representante) sem descartar as demais.
export function chooseAttributionRepresentative(variants = []) {
  return [...variants].sort((a, b) =>
    attributionTier(a) - attributionTier(b)
    || (commissionOf(b) ?? -1) - (commissionOf(a) ?? -1)
    || (priceOf(a) ?? Infinity) - (priceOf(b) ?? Infinity)
    || (Number(b.priority) || 0) - (Number(a.priority) || 0)
    || timeOf(a.created_at ?? a.offerCreatedAt ?? a.createdAt)
      - timeOf(b.created_at ?? b.offerCreatedAt ?? b.createdAt)
    || String(a.offer_id || a.id || '').localeCompare(String(b.offer_id || b.id || '')),
  )[0] || null;
}

// Similaridade de título entre fontes: mesma marca e mesmos
// discriminadores de variante são obrigatórios; modelos presentes dos
// dois lados precisam se cruzar (buds6 ≠ buds5); tokens centrais com
// Jaccard >= 0.7. Título exato entre fontes quase nunca bate ("Fone
// Bluetooth..." vs "Fone de ouvido Bluetooth..."), chave exata não basta.
export const CANONICAL_TITLE_SIMILARITY = 0.7;

export function sameCanonicalProduct(a = {}, b = {}) {
  const ia = extractCanonicalIdentity(a);
  const ib = extractCanonicalIdentity(b);
  if (!canonicalProductKey(a) || !canonicalProductKey(b)) return false;
  if (ia.brand && ib.brand && ia.brand !== ib.brand) return false;
  if (ia.variantTokens.join('+') !== ib.variantTokens.join('+')) return false;
  if (ia.modelTokens.length && ib.modelTokens.length
    && !ia.modelTokens.some(t => ib.modelTokens.includes(t))) return false;
  const setA = new Set(ia.coreTokens);
  const setB = new Set(ib.coreTokens);
  const intersection = [...setA].filter(t => setB.has(t)).length;
  const union = new Set([...setA, ...setB]).size;
  return union > 0 && intersection / union >= CANONICAL_TITLE_SIMILARITY;
}

// Agrupa ofertas (uma por offer_id) em clusters canônicos com tolerância
// de preço. Preserva TODAS as variantes com fonte/link/SubIDs/histórico.
export function groupCanonicalOffers(offers = []) {
  const eligible = [];
  const singles = [];
  for (const offer of offers) {
    if (canonicalProductKey(offer)) eligible.push(offer);
    else singles.push(offer);
  }
  // Union-find por similaridade (candidatos de um ciclo são centenas;
  // comparação par a par dentro do ciclo é barata e determinística).
  const parent = eligible.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      if (sameCanonicalProduct(eligible[i], eligible[j])) {
        parent[find(i)] = find(j);
      }
    }
  }
  const byRoot = new Map();
  eligible.forEach((offer, i) => {
    const root = find(i);
    if (!byRoot.has(root)) byRoot.set(root, []);
    byRoot.get(root).push(offer);
  });
  const groups = [];
  for (const members of byRoot.values()) {
    const key = canonicalProductKey(members[0]);
    // Clusters por preço: ordena e corta quando a razão passa da
    // tolerância em relação ao menor preço do cluster corrente.
    const sorted = [...members].sort((a, b) => (priceOf(a) ?? Infinity) - (priceOf(b) ?? Infinity));
    let cluster = [];
    let clusterMin = null;
    const flush = () => {
      if (!cluster.length) return;
      const representative = chooseAttributionRepresentative(cluster);
      groups.push({
        key,
        representative,
        variants: cluster.map(v => ({
          offer_id: v.offer_id || v.id || null,
          source: v.source || null,
          affiliate_url: v.affiliate_url || v.affiliateUrl || null,
          product_url: v.product_url || v.productUrl || null,
          sub_ids: v.sub_ids || v.subIds || v.subid || v.subId || null,
          commission_rate: commissionOf(v),
          current_price: priceOf(v),
          original_price: Number(v.original_price ?? v.originalPrice) || null,
          price_history_count: Number(v.price_history_count ?? v.priceHistoryCount) || 0,
          fingerprint: v.fingerprint || null,
          canonical_offer_id: v.canonical_offer_id || null,
          is_representative: v === representative,
        })),
        sources: [...new Set(cluster.map(v => String(v.source || 'UNKNOWN').toUpperCase()))],
        duplicateOfferIds: cluster
          .filter(v => v !== representative)
          .map(v => v.offer_id || v.id),
      });
      cluster = [];
      clusterMin = null;
    };
    for (const member of sorted) {
      const price = priceOf(member);
      if (cluster.length && price !== null && clusterMin !== null
        && price / clusterMin > CANONICAL_PRICE_TOLERANCE) flush();
      if (!cluster.length) clusterMin = price;
      cluster.push(member);
    }
    flush();
  }
  for (const offer of singles) {
    groups.push({
      key: null,
      representative: offer,
      variants: [{
        offer_id: offer.offer_id || offer.id || null,
        source: offer.source || null,
        affiliate_url: offer.affiliate_url || offer.affiliateUrl || null,
        product_url: offer.product_url || offer.productUrl || null,
        sub_ids: offer.sub_ids || offer.subIds || offer.subid || offer.subId || null,
        commission_rate: commissionOf(offer),
        current_price: priceOf(offer),
        original_price: Number(offer.original_price ?? offer.originalPrice) || null,
        price_history_count: Number(offer.price_history_count ?? offer.priceHistoryCount) || 0,
        fingerprint: offer.fingerprint || null,
        canonical_offer_id: offer.canonical_offer_id || null,
        is_representative: true,
      }],
      sources: [String(offer.source || 'UNKNOWN').toUpperCase()],
      duplicateOfferIds: [],
    });
  }
  return groups;
}

// Para o ciclo de seleção: conjunto de offer_ids segurados como duplicata
// canônica (não representantes) + os grupos para log/evidência. A mesma
// oferta (representante) pode ir a vários destinos (roteamento existente);
// o que nunca acontece é duas ofertas da mesma promoção em destinos
// diferentes no mesmo ciclo.
export function planCanonicalDedup(offers = []) {
  const groups = groupCanonicalOffers(offers);
  const heldOfferIds = new Set();
  for (const group of groups) {
    for (const id of group.duplicateOfferIds) if (id) heldOfferIds.add(id);
  }
  return {
    groups,
    heldOfferIds,
    duplicateGroups: groups.filter(g => g.duplicateOfferIds.length > 0),
  };
}
