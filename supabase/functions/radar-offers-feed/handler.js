const ACCOUNT_SLUG = 'emersongabriel29-888956';
const MAX_LIMIT = 60;
const aliases = { magalu: ['magalu', 'magazineluiza'], mercadolivre: ['mercadolivre', 'meli'] };
export function storeTokens(stores) {
  return [...new Set(stores.flatMap(value => {
    const key = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return aliases[key] || [key];
  }))];
}
function boundedInt(value, fallback, max) {
  if (value === null || value === '') return fallback;
  if (!/^\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 1 && number <= max ? number : null;
}
export function feedQuery(url) {
  const page = boundedInt(url.searchParams.get('page'), 1, 10000);
  const limit = boundedInt(url.searchParams.get('limit'), 30, MAX_LIMIT);
  const sort = url.searchParams.get('sort') || 'recent';
  const stores = url.searchParams.getAll('store');
  const catalog = url.searchParams.get('catalog');
  if (page === null || limit === null || !['recent', 'discount', 'score'].includes(sort) || (catalog !== null && catalog !== '1') || stores.length > 20 || stores.some(value => !value.trim() || value.length > 80) || storeTokens(stores).some(value => !value)) return null;
  return { page, limit, sort, stores, catalog: catalog === '1', q: (url.searchParams.get('q') || '').trim().slice(0,120), category: (url.searchParams.get('category') || '').trim().slice(0,128), id: (url.searchParams.get('id') || '').trim().slice(0,128) };
}
export function buildOffersQuery(input) {
  const params = [ACCOUNT_SLUG];
  const filters = [
    'a.slug=$1', "a.status='ACTIVE'", "o.status IN ('APPROVED','PUBLISHED')",
    "EXISTS (SELECT 1 FROM public.offer_price_history ph WHERE ph.account_id=o.account_id AND ph.offer_id=o.id AND ph.source_type='OFFICIAL_API' AND ph.verified_at > now()-interval '24 hours' AND ph.original_price IS NOT NULL AND ph.price=o.current_price AND ph.original_price=o.original_price AND ph.verified_at=(SELECT MAX(ph2.verified_at) FROM public.offer_price_history ph2 WHERE ph2.account_id=ph.account_id AND ph2.offer_id=ph.offer_id AND ph2.source_type='OFFICIAL_API'))",
  ];
  if(input.q) { params.push('%'+input.q+'%'); filters.push(`(o.title ILIKE $${params.length} OR o.source ILIKE $${params.length})`); }
  if(input.category) { params.push(input.category); filters.push(`c.name=$${params.length}`); }
  if(input.id) { params.push(input.id); filters.push(`o.id=$${params.length}`); }
  if(input.stores.length) { params.push(storeTokens(input.stores)); filters.push(`regexp_replace(lower(o.source),'[^a-z0-9]','','g')=ANY($${params.length}::text[])`); }
  const from = `FROM public.offers o JOIN public.accounts a ON a.id=o.account_id LEFT JOIN public.categories c ON c.id=o.category_id AND c.account_id=o.account_id WHERE ${filters.join(' AND ')}`;
  const order = input.sort === 'discount' ? 'o.discount_percent DESC,o.created_at DESC' : input.sort === 'score' ? 'o.radar_score DESC,o.score DESC,o.created_at DESC' : 'o.created_at DESC';
  return {
    count: `SELECT count(*)::int AS total ${from}`, countParams: params,
    rows: `SELECT o.id,o.title,o.source,o.current_price AS "currentPrice",o.original_price AS "originalPrice",o.image_url AS "imageUrl",o.affiliate_url AS "affiliateUrl",o.discount_percent AS "discountPercent",o.radar_score AS "radarScore",o.score,o.coupon_code AS "couponCode",o.created_at AS "createdAt",c.name AS category,c.icon AS "categoryIcon",o.subcategory ${from} ORDER BY ${order},o.id DESC LIMIT $${params.length+1} OFFSET $${params.length+2}`,
    rowsParams: [...params,input.limit,(input.page-1)*input.limit],
  };
}
function json(body,status=200,extra={}) {
  return new Response(JSON.stringify(body), {status,headers:{'content-type':'application/json; charset=utf-8','cache-control':status===200?'public, max-age=30, stale-while-revalidate=60':'no-store','access-control-allow-origin':'*','access-control-allow-methods':'GET, OPTIONS','access-control-allow-headers':'accept, content-type',...extra}});
}
function publicHttps(value) {
  if(typeof value !== 'string') return '';
  try {const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?value:'';}catch{return '';}
}
export function createFeedHandler({getDb,now=()=>new Date().toISOString()}) {
  return async request => {
    if(request.method==='OPTIONS')return json({ok:true});
    if(request.method!=='GET')return json({error:'METHOD_NOT_ALLOWED'},405,{'allow':'GET, OPTIONS'});
    const input=feedQuery(new URL(request.url));
    if(!input)return json({error:'INVALID_QUERY'},400);
    try {
      const db=getDb();
      const common={source:'Radar Promo Brasil',generatedAt:now(),contractVersion:4,currency:'BRL',priceUnit:'BRL_CENTS',page:input.page,limit:input.limit};
      if(input.catalog) {
        const params=[ACCOUNT_SLUG,input.limit,(input.page-1)*input.limit];
        const [categories,stores]=await Promise.all([
          db.unsafe("SELECT DISTINCT trim(c.name) AS name FROM public.categories c JOIN public.accounts a ON a.id=c.account_id WHERE a.slug=$1 AND a.status='ACTIVE' AND c.name IS NOT NULL AND trim(c.name)<>'' ORDER BY name LIMIT $2 OFFSET $3",params),
          db.unsafe("SELECT DISTINCT trim(o.source) AS name FROM public.offers o JOIN public.accounts a ON a.id=o.account_id WHERE a.slug=$1 AND a.status='ACTIVE' AND o.status IN ('APPROVED','PUBLISHED') AND o.source IS NOT NULL AND trim(o.source)<>'' ORDER BY name LIMIT $2 OFFSET $3",params),
        ]);
        const categoryNames=categories.map(row=>row.name),storeNames=stores.map(row=>row.name);
        return json({...common,categories:categoryNames,stores:storeNames,total:0,offers:[],status:categoryNames.length||storeNames.length?'live':'empty',hasMore:categories.length===input.limit||stores.length===input.limit});
      }
      const query=buildOffersQuery(input);
      const [counts,rows]=await Promise.all([db.unsafe(query.count,query.countParams),db.unsafe(query.rows,query.rowsParams)]);
      const total=Number(counts[0]?.total||0);
      const offers=[];let filteredOut=0;
      for(const row of rows){const affiliateUrl=publicHttps(row.affiliateUrl);if(!(Number(row.currentPrice)>0)||!affiliateUrl){filteredOut++;console.warn('[radar-offers-feed] oferta filtrada na saída',JSON.stringify({id:row.id??null,reason:Number(row.currentPrice)>0?'NON_HTTPS_AFFILIATE_URL':'NON_POSITIVE_PRICE'}));continue;}offers.push({...row,imageUrl:publicHttps(row.imageUrl),affiliateUrl});}
      return json({...common,total,hasMore:input.page*input.limit<total,status:total>0?'live':'empty',...(filteredOut?{filteredOut}:{}),offers});
    }catch(error){
      // J4: indisponível ≠ vazio — status/code próprios, total null
      // (desconhecido) e retry-after; detalhe interno nunca vaza.
      const rateLimited=Number(error?.status)===429||/\b429\b|rate.?limit|too many requests/i.test(String(error?.code||'')+' '+String(error?.message||''));
      const retryAfterSeconds=Math.max(5,Math.min(3600,Math.ceil(Number(error?.retryAfterSeconds??error?.retry_after))||60));
      return json({error:input.catalog?'Catálogo temporariamente indisponível.':'Feed temporariamente indisponível.',status:'unavailable',code:rateLimited?'FEED_RATE_LIMITED':(input.catalog?'CATALOG_DATABASE_ERROR':'FEED_DATABASE_ERROR'),total:null,hasMore:false,offers:[],retryAfterSeconds},503,{'retry-after':String(retryAfterSeconds)});
    }
  };
}
