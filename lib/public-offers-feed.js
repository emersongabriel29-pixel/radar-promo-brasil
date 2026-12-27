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

export const PUBLIC_FEED_SLUG = 'emersongabriel29-888956';
export const PUBLIC_FEED_CONTRACT_VERSION = 5;

const SORTS = {
  discount: 'o.discount_percent DESC, o.created_at DESC',
  score: 'o.radar_score DESC, o.score DESC, o.created_at DESC',
  recent: 'o.created_at DESC',
};

const ELIGIBLE = `o.status IN ('APPROVED','PUBLISHED') AND o.current_price>0 AND o.affiliate_url LIKE 'https://%'
  AND EXISTS (
    SELECT 1 FROM offer_price_history ph
    WHERE ph.account_id=o.account_id AND ph.offer_id=o.id
      AND ph.source_type='OFFICIAL_API'
      AND ph.verified_at > now()-interval '24 hours'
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

export function createPublicFeedHandler({ db, storage, publicFeedImages, slug = PUBLIC_FEED_SLUG, now = () => new Date() }) {
  return async function publicFeedHandler(req, res) {
    const parsed = parsePublicFeedQuery(req.query || {});
    const queries = buildPublicFeedQueries(parsed, slug);
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.setHeader('Access-Control-Allow-Origin', '*');
    const base = {
      source: 'Radar Promo Brasil',
      generatedAt: now().toISOString(),
      contractVersion: PUBLIC_FEED_CONTRACT_VERSION,
      currency: 'BRL',
      priceUnit: 'BRL_CENTS',
    };
    if (parsed.catalog) {
      const rows = (await db.query(queries.catalogSql, queries.catalogParams)).rows;
      const categories = [...new Set(rows.map(r => r.category).filter(Boolean))].sort();
      const stores = [...new Set(rows.map(r => r.store).filter(Boolean))].sort();
      return res.json({ ...base, page: parsed.page, categories, stores, total: 0, offers: [], hasMore: false, status: categories.length || stores.length ? 'live' : 'empty' });
    }
    const count = await db.query(queries.countSql, queries.countParams);
    const total = count.rows[0]?.total || 0;
    const rows = total === 0 ? [] : (await db.query(queries.rowsSql, queries.rowsParams)).rows;
    return res.json({
      ...base,
      page: parsed.page,
      limit: parsed.limit,
      total,
      hasMore: parsed.page * parsed.limit < total,
      // Honest empty state: the catalog is really empty until collection is
      // re-enabled (separate step) and offers pass automatic selection with
      // an official price revalidated <=24h. Never fabricate.
      status: total > 0 ? 'live' : 'empty',
      ...(total === 0 ? { message: 'Nenhuma oferta verificada no momento. Novas ofertas aparecem aqui após a seleção automática e a validação oficial de preço.' } : {}),
      offers: await publicFeedImages(rows, storage),
    });
  };
}
