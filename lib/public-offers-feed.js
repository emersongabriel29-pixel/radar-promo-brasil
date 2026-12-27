// Public, read-only offers feed for the public site and the Android app.
//
// Data exposure is the same class already published by /api/public/storefront
// and by the legacy Supabase radar-offers-feed: only APPROVED/PUBLISHED offers
// whose latest OFFICIAL_API price check is <=24h old and matches the stored
// prices. No credential is required, so no secret ever ships in the APK or in
// the browser. The token-protected /api/public/offers-feed is unchanged.
//
// Prices are transmitted in cents (priceUnit BRL_CENTS), preserving the
// contract the site and the app already convert at their boundary.

import { notExpired48hSql } from './offer-expiry-core.js';

export const PUBLIC_FEED_SLUG = 'emersongabriel29-888956';
export const PUBLIC_FEED_CONTRACT_VERSION = 5;

const SORTS = {
  discount: 'o.discount_percent DESC, o.created_at DESC',
  score: 'o.radar_score DESC, o.score DESC, o.created_at DESC',
  recent: 'o.created_at DESC',
};

// J6 (2026-12-27): além do preço oficial ≤24h abaixo, o feed/catálogo
// público nunca mostra oferta >48h sem revalidação, mesmo antes do cron
// de expiração do minuto 23 (filtro na leitura, lib/offer-expiry-core.js).
const ELIGIBLE = `o.status IN ('APPROVED','PUBLISHED') AND o.current_price>0 AND o.affiliate_url LIKE 'https://%'
  AND ${notExpired48hSql('o')}
  AND EXISTS (
    SELECT 1 FROM offer_price_history ph
    WHERE ph.account_id=o.account_id AND ph.offer_id=o.id
      AND ph.source_type='OFFICIAL_API'
      AND ph.verified_at >= now()-interval '24 hours' AND ph.verified_at <= now()
      AND ph.price=o.current_price
      AND ph.original_price IS NOT DISTINCT FROM o.original_price
      AND ph.verified_at=(
        SELECT MAX(ph2.verified_at) FROM offer_price_history ph2
        WHERE ph2.account_id=ph.account_id AND ph2.offer_id=ph.offer_id
          AND ph2.source_type='OFFICIAL_API'
      )
  )`;

export function parsePublicFeedQuery(query = {}) {
  const integer = (value, fallback, max) =>
    Math.max(1, Math.min(max, Number.parseInt(String(value ?? fallback), 10) || fallback));
  const stores = query.store == null ? [] : Array.isArray(query.store) ? query.store : [query.store];
  return {
    page: integer(query.page, 1, 10000),
    limit: integer(query.limit, 30, 60),
    q: String(query.q || '').trim().slice(0, 120),
    category: String(query.category || '').trim().slice(0, 80),
    id: String(query.id || '').trim().slice(0, 128),
    sort: SORTS[query.sort] ? query.sort : 'recent',
    catalog: query.catalog === '1',
    stores: [...new Set(stores.map(s => String(s).trim().slice(0, 80)).filter(Boolean))].slice(0, 20),
  };
}

export function buildPublicFeedQueries(parsed, slug = PUBLIC_FEED_SLUG) {
  const params = [slug];
  let filters = ELIGIBLE;
  if (parsed.q) { params.push('%' + parsed.q + '%'); filters += ` AND (o.title ILIKE $${params.length} OR o.source ILIKE $${params.length})`; }
  if (parsed.category) { params.push(parsed.category); filters += ` AND c.name=$${params.length}`; }
  if (parsed.id) { params.push(parsed.id); filters += ` AND o.id=$${params.length}`; }
  if (parsed.stores.length) {
    const placeholders = parsed.stores.map(store => { params.push(store); return `$${params.length}`; });
    filters += ` AND o.source IN (${placeholders.join(',')})`;
  }
  const from = `FROM offers o
    JOIN accounts a ON a.id=o.account_id
    LEFT JOIN categories c ON c.id=o.category_id AND c.account_id=o.account_id
    WHERE a.slug=$1 AND a.status='ACTIVE' AND ${filters}`;
  return {
    countSql: `SELECT count(*)::int AS total ${from}`,
    countParams: params,
    rowsSql: `SELECT o.id,o.title,o.source,o.current_price AS "currentPrice",
        o.original_price AS "originalPrice",o.image_url AS "imageUrl",
        o.image_storage_key AS "imageStorageKey",o.affiliate_url AS "affiliateUrl",
        o.discount_percent AS "discountPercent",o.radar_score AS "radarScore",
        o.score,o.coupon_code AS "couponCode",o.created_at AS "createdAt",
        c.name AS "category",c.icon AS "categoryIcon",o.subcategory
      ${from}
      ORDER BY ${SORTS[parsed.sort]},o.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    rowsParams: params.concat([parsed.limit, (parsed.page - 1) * parsed.limit]),
    catalogSql: `SELECT DISTINCT c.name AS category, o.source AS store ${from}`,
    catalogParams: params,
  };
}

// J4 (2026-12-27): vazio honesto sob falha/429. Indisponível NÃO é zero
// oferta: falha do banco/provedor responde 503 com status 'unavailable',
// code próprio, total null (desconhecido, não 0) e Retry-After. Se houver
// último catálogo bom em memória (≤5 min — teto das URLs de imagem
// assinadas, ttl 300s, e bem dentro da janela de preço oficial ≤24h), ele
// é servido rotulado status 'stale' com o generatedAt original; o cliente
// (site/app) deve mostrar "atualizado às HH:MM, tentando de novo", nunca
// fingir catálogo vazio nem catálogo fresco.
export const PUBLIC_FEED_STALE_MAX_MS = 5 * 60 * 1000;

export function classifyFeedError(error) {
  const status = Number(error?.status ?? error?.statusCode ?? error?.response?.status);
  const text = String(error?.code || '') + ' ' + String(error?.message || error || '');
  const rateLimited = status === 429 || /\b429\b|rate.?limit|too many requests|quota|resource_exhausted/i.test(text);
  const rawRetry = Number(error?.retryAfterSeconds ?? error?.retry_after ?? error?.retryAfter);
  const retryAfterSeconds = Number.isFinite(rawRetry) && rawRetry > 0
    ? Math.max(5, Math.min(3600, Math.ceil(rawRetry)))
    : 60;
  return rateLimited
    ? { code: 'FEED_RATE_LIMITED', retryAfterSeconds, message: 'Feed temporariamente limitado pelo provedor (429). Tente novamente após o tempo indicado; isto não significa catálogo vazio.' }
    : { code: 'FEED_UNAVAILABLE', retryAfterSeconds, message: 'Feed temporariamente indisponível. Tente novamente após o tempo indicado; isto não significa catálogo vazio.' };
}

// Defesa em profundidade: o SQL já exige preço>0 e link HTTPS, mas item que
// escapar (dado legado, hidratação) nunca some em silêncio — sai do feed com
// log estruturado e contagem `filteredOut` na resposta.
export function filterPublishableOffers(offers, log = console) {
  const kept = [], dropped = [];
  for (const offer of offers || []) {
    const price = Number(offer?.currentPrice);
    const link = String(offer?.affiliateUrl || '');
    if (!Number.isFinite(price) || price <= 0) dropped.push({ id: offer?.id ?? null, reason: 'NON_POSITIVE_PRICE' });
    else if (!/^https:\/\//i.test(link)) dropped.push({ id: offer?.id ?? null, reason: 'NON_HTTPS_AFFILIATE_URL' });
    else kept.push(offer);
  }
  if (dropped.length) log.warn('[public-feed] ofertas filtradas na saída', JSON.stringify({ filteredOut: dropped.length, dropped: dropped.slice(0, 20) }));
  return { offers: kept, filteredOut: dropped.length };
}

export function createPublicFeedHandler({ db, storage, publicFeedImages, slug = PUBLIC_FEED_SLUG, now = () => new Date(), log = console }) {
  // Último catálogo bom por assinatura de consulta (memória da instância;
  // some no restart — aí a falha volta a ser 503 honesto, sem inventar).
  const lastGood = new Map();
  return async function publicFeedHandler(req, res) {
    const parsed = parsePublicFeedQuery(req.query || {});
    const queries = buildPublicFeedQueries(parsed, slug);
    const cacheKey = JSON.stringify([slug, parsed]);
    res.setHeader('Access-Control-Allow-Origin', '*');
    const base = {
      source: 'Radar Promo Brasil',
      generatedAt: now().toISOString(),
      contractVersion: PUBLIC_FEED_CONTRACT_VERSION,
      currency: 'BRL',
      priceUnit: 'BRL_CENTS',
    };
    try {
      let body;
      if (parsed.catalog) {
        const rows = (await db.query(queries.catalogSql, queries.catalogParams)).rows;
        const categories = [...new Set(rows.map(r => r.category).filter(Boolean))].sort();
        const stores = [...new Set(rows.map(r => r.store).filter(Boolean))].sort();
        body = { ...base, page: parsed.page, categories, stores, total: 0, offers: [], hasMore: false, status: categories.length || stores.length ? 'live' : 'empty' };
      } else {
        const count = await db.query(queries.countSql, queries.countParams);
        const total = count.rows[0]?.total || 0;
        const rows = total === 0 ? [] : (await db.query(queries.rowsSql, queries.rowsParams)).rows;
        const { offers, filteredOut } = filterPublishableOffers(await publicFeedImages(rows, storage), log);
        body = {
          ...base,
          page: parsed.page,
          limit: parsed.limit,
          total,
          hasMore: parsed.page * parsed.limit < total,
          // Honest empty state: the catalog is really empty until collection is
          // re-enabled (separate step) and offers pass automatic selection with
          // an official price revalidated <=24h. Never fabricate. Falha é
          // 'unavailable' (catch abaixo), nunca 'empty'.
          status: total > 0 ? 'live' : 'empty',
          ...(total === 0 ? { message: 'Nenhuma oferta verificada no momento. Novas ofertas aparecem aqui após a seleção automática e a validação oficial de preço.' } : {}),
          ...(filteredOut ? { filteredOut } : {}),
          offers,
        };
      }
      lastGood.set(cacheKey, { body, at: now().getTime() });
      if (lastGood.size > 200) for (const [key, entry] of lastGood) if (now().getTime() - entry.at > PUBLIC_FEED_STALE_MAX_MS) lastGood.delete(key);
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=240, stale-if-error=300');
      return res.json(body);
    } catch (error) {
      const failure = classifyFeedError(error);
      const cached = lastGood.get(cacheKey);
      const cacheAgeMs = cached ? now().getTime() - cached.at : Infinity;
      log.warn('[public-feed] indisponível', JSON.stringify({ code: failure.code, retryAfterSeconds: failure.retryAfterSeconds, catalog: parsed.catalog, staleServed: cacheAgeMs <= PUBLIC_FEED_STALE_MAX_MS }));
      res.setHeader('Retry-After', String(failure.retryAfterSeconds));
      if (cached && cacheAgeMs <= PUBLIC_FEED_STALE_MAX_MS) {
        res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        return res.json({
          ...cached.body,
          status: 'stale',
          stale: true,
          code: 'FEED_STALE_CACHE',
          message: 'Mostrando o último catálogo verificado (generatedAt) enquanto o feed se recupera.',
          servedAt: now().toISOString(),
          retryAfterSeconds: failure.retryAfterSeconds,
        });
      }
      res.setHeader('Cache-Control', 'no-store');
      return res.status(503).json({
        ...base,
        page: parsed.page,
        limit: parsed.limit,
        // total null = desconhecido. Zero aqui mentiria "catálogo vazio".
        total: null,
        hasMore: false,
        status: 'unavailable',
        code: failure.code,
        error: failure.message,
        message: failure.message,
        retryAfterSeconds: failure.retryAfterSeconds,
        offers: [],
        ...(parsed.catalog ? { categories: [], stores: [] } : {}),
      });
    }
  };
}
