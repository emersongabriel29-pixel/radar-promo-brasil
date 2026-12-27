import { config } from 'hatchable';
import { db } from 'lib/radar-db.js';
import { fetchWithRetry } from 'lib/http-retry.js';
import { isRetryableShopeeErrorCode, shopeeRetryDelay } from 'lib/shopee-api-errors.js';
import { fingerprint } from 'lib/automation.js';
import { directImageUrl, httpsUrl } from 'lib/validation.js';
// API catalog items are not filtered by product category.
import { formatPromo } from 'lib/promo-message.js';
import { cacheOfferImage } from 'lib/offer-images.js';
import { classifyProduct } from 'lib/category-classifier.js';
import { isAdultProduct } from 'lib/product-safety.js';
import { selectShopeeKeywords, getShopeeKeywordQualityPenalty } from 'lib/shopee-keywords.js';
import { isShopeeShopId, isShopeeItemId } from 'lib/shopee-ids.js';
import { SHOPEE_MAX_PER_ROUND_CONFIG, parseShopeeImportConfig, planShopeeImport } from 'lib/shopee-import-core.js';

export const access = 'scheduler';
export const methods = ['POST'];
const API_URL = 'https://open-api.affiliate.shopee.com.br/graphql';
const clean = (v, n=300) => String(v ?? '').trim().slice(0,n);
const shopTypeCodes = value => (Array.isArray(value)?value:String(value??'').split(',')).map(Number).filter(Number.isFinite);
const fromB64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
const list = body => Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : Array.isArray(body?.items) ? body.items : [];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
// Database operations are throttled by the per-candidate pause below.

async function credentials(row) {
  // Match the canonical key priority used by the credential-saving endpoint.
  let master = String(await config.get('API_CREDENTIALS_MASTER_KEY') || '');
  if (master.length < 32) master = String(await config.get('CONNECTOR_ENCRYPTION_KEY') || '');
  if (master.length < 32) throw new Error('credential_key_missing');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(master+'|radar-marketplace-credentials|'+row.account_id+'|SHOPEE'));
  const key = await crypto.subtle.importKey('raw', digest, {name:'AES-GCM'}, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(row.nonce)},key,fromB64(row.credentials_enc));
  return JSON.parse(new TextDecoder().decode(plain));
}
async function request(creds, query, variables, attempt = 0) {
  const payload = {query, ...(variables ? {variables} : {})};
  const appId = clean(creds.appId,200), secret = clean(creds.apiSecret,4096);
  if (!appId || !secret) throw new Error('credentials_missing');
  const timestamp = String(Math.floor(Date.now()/1000)), body = JSON.stringify(payload);
  const signature = hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(appId+timestamp+body+secret)));
  const response = await fetchWithRetry(API_URL,{method:'POST',headers:{'content-type':'application/json',accept:'application/json',authorization:'SHA256 Credential='+appId+', Timestamp='+timestamp+', Signature='+signature},body,signal:AbortSignal.timeout(8000)},{attempts:2,timeoutMs:8000,budget:{provider:'shopee'}});
  const raw = await response.text(); let data;
  try { data = raw ? JSON.parse(raw) : {}; } catch { throw new Error('invalid_api_response'); }
  if (!response.ok || data.errors?.length) {
    const code = clean(data.errors?.[0]?.extensions?.code || '',60);
    if (isRetryableShopeeErrorCode(code, attempt)) {
      await pause(shopeeRetryDelay(attempt));
      return request(creds,query,variables,attempt+1);
    }
    throw new Error('shopee_api_'+(code || response.status));
  }
  return data;
}
async function requestProductPages(creds, query, variables, maxPages = 1) {
  const nodes = [];
  let page = Math.max(1, Number(variables?.page) || 1);
  let hasNextPage = false;
  let pagesFetched = 0;
  do {
    const response = await request(creds,query,{...variables,page});
    const result = response.data?.productOfferV2;
    nodes.push(...list(result?.nodes));
    hasNextPage = Boolean(result?.pageInfo?.hasNextPage);
    pagesFetched++;
    page++;
  } while (hasNextPage && pagesFetched < maxPages);
  return {nodes,pagesFetched,hasNextPage,nextPage:hasNextPage?page:null};
}
async function getShopeeDiscoveryPage(accountId, discoveryKey, sortType) {
  const result = await db.query(
    'SELECT next_page FROM shopee_discovery_cursors WHERE account_id=$1 AND discovery_key=$2 AND sort_type=$3 LIMIT 1',
    [accountId,discoveryKey,sortType]
  );
  return Math.max(1, Number(result.rows[0]?.next_page) || 1);
}
async function saveShopeeDiscoveryPage(accountId, discoveryKey, sortType, result) {
  const nextPage = result.hasNextPage ? result.nextPage : 1;
  await db.query(
    `INSERT INTO shopee_discovery_cursors(account_id,discovery_key,sort_type,next_page,pages_completed,last_page_count,last_has_next_page,updated_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,now())
     ON CONFLICT(account_id,discovery_key,sort_type) DO UPDATE SET
       next_page=EXCLUDED.next_page,
       pages_completed=shopee_discovery_cursors.pages_completed+EXCLUDED.pages_completed,
       last_page_count=EXCLUDED.last_page_count,
       last_has_next_page=EXCLUDED.last_has_next_page,
       updated_at=now()`,
    [accountId,discoveryKey,sortType,nextPage,result.pagesFetched,result.nodes.length,result.hasNextPage]
  );
}
async function persistShopeeDiscoveryItems(accountId, products) {
  const rows = [];
  for (const product of products) {
    const title = clean(product.productName,220);
    const productUrl = httpsUrl(product.productLink,2000) || '';
    const affiliateUrl = httpsUrl(product.offerLink,2000) || '';
    const imageUrl = directImageUrl(product.imageUrl) ? product.imageUrl : '';
    const price = Number(product.priceMin);
    const commission = Number(product.commissionRate);
    const ratingRaw = Number(product.ratingStar);
    const rating = Number.isFinite(ratingRaw) && ratingRaw > 0 ? (ratingRaw > 5 ? ratingRaw / 20 : ratingRaw) : null;
    const sales = Number(product.sales);
    const missingFields = [];
    if (!title) missingFields.push('title');
    if (!productUrl) missingFields.push('productUrl');
    if (!affiliateUrl) missingFields.push('affiliateUrl');
    if (!Number.isFinite(price) || price<=0) missingFields.push('priceMin');
    const externalId = clean(product.itemId,80) || productUrl || [clean(product.shopId,80),title].filter(Boolean).join(':');
    if (!externalId) continue;
    rows.push({
      id:crypto.randomUUID(),external_id:externalId,title,brand_name:'',
      product_url:productUrl,affiliate_url:affiliateUrl,image_url:imageUrl,
      price_cents:Number.isFinite(price)&&price>0?Math.round(price*100):null,
      commission_rate:Number.isFinite(commission)?commission:null,
      rating:Number.isFinite(rating)&&rating>0?rating:null,
      sales_count:Number.isFinite(sales)&&sales>=0?Math.floor(sales):null,
      available:null,
      processing_status:missingFields.length?'INCOMPLETE':'DISCOVERED',
      raw_data:{...product,shopType:clean(product.__shopType,80),isOfficialShop:product.__isOfficialShop===true,radarDiscovery:{keyword:clean(product.__radarKeyword,120),source:(product.__discoverySources||[product.__discoverySource]).join(','),missingFields}}
    });
  }
  let stored = 0;
  for (let offset=0; offset<rows.length; offset+=100) {
    const batch = rows.slice(offset,offset+100);
    await db.query(
      `INSERT INTO affiliate_discovery_items(
        id,account_id,marketplace,kind,external_id,title,brand_name,product_url,affiliate_url,image_url,
        price_cents,commission_rate,rating,sales_count,available,processing_status,raw_data,first_seen_at,last_seen_at
      )
      SELECT x.id,$1,'SHOPEE','PRODUCT',x.external_id,x.title,x.brand_name,x.product_url,x.affiliate_url,x.image_url,
        x.price_cents,x.commission_rate,x.rating,x.sales_count,x.available,x.processing_status,x.raw_data,now(),now()
      FROM jsonb_to_recordset($2::jsonb) AS x(
        id text,external_id text,title text,brand_name text,product_url text,affiliate_url text,image_url text,
        price_cents bigint,commission_rate numeric,rating numeric,sales_count bigint,available boolean,
        processing_status text,raw_data jsonb
      )
      ON CONFLICT(account_id,marketplace,kind,external_id) DO UPDATE SET
        title=EXCLUDED.title,brand_name=EXCLUDED.brand_name,product_url=EXCLUDED.product_url,
        affiliate_url=EXCLUDED.affiliate_url,image_url=EXCLUDED.image_url,price_cents=EXCLUDED.price_cents,
        commission_rate=EXCLUDED.commission_rate,rating=EXCLUDED.rating,sales_count=EXCLUDED.sales_count,
        available=EXCLUDED.available,raw_data=EXCLUDED.raw_data,last_seen_at=now(),
        processing_status=CASE
          WHEN EXCLUDED.processing_status='BLOCKED' THEN 'BLOCKED'
          WHEN affiliate_discovery_items.processing_status IN ('IMPORTED','DUPLICATE') THEN affiliate_discovery_items.processing_status
          ELSE EXCLUDED.processing_status
        END,
        processing_error=CASE WHEN affiliate_discovery_items.processing_status IN ('IMPORTED','DUPLICATE') THEN affiliate_discovery_items.processing_error ELSE '' END,
        processed_at=CASE WHEN affiliate_discovery_items.processing_status IN ('IMPORTED','DUPLICATE') THEN affiliate_discovery_items.processed_at ELSE NULL END,
        offer_id=CASE WHEN affiliate_discovery_items.processing_status IN ('IMPORTED','DUPLICATE') THEN affiliate_discovery_items.offer_id ELSE NULL END`,
      [accountId,JSON.stringify(batch)]
    );
    await db.query(
      `INSERT INTO affiliate_discovery_snapshots(id,account_id,marketplace,kind,external_id,sales_count,price_cents,commission_rate,rating,captured_at)
       SELECT gen_random_uuid()::text,$1,'SHOPEE','PRODUCT',x.external_id,x.sales_count,x.price_cents,x.commission_rate,x.rating,now()
       FROM jsonb_to_recordset($2::jsonb) AS x(external_id text,sales_count bigint,price_cents bigint,commission_rate numeric,rating numeric)
       WHERE x.sales_count IS NOT NULL OR x.rating IS NOT NULL`,
      [accountId,JSON.stringify(batch.map(item=>({external_id:item.external_id,sales_count:item.sales_count,price_cents:item.price_cents,commission_rate:item.commission_rate,rating:item.rating}))) ]
    );
    stored += batch.length;
  }
  const incompleteRows = rows.filter(item=>item.processing_status==='INCOMPLETE');
  const blockedRows = rows.filter(item=>item.processing_status==='BLOCKED');
  return {
    stored,
    incomplete:incompleteRows.length,
    blocked:blockedRows.length,
    incompletePreview:incompleteRows.slice(0,30).map(item=>({itemId:item.external_id,title:item.title,missingFields:item.raw_data?.radarDiscovery?.missingFields||[]})),
    safetyBlockedPreview:blockedRows.slice(0,30).map(item=>({itemId:item.external_id,title:item.title,reason:'blocked_by_product_safety_policy'}))
  };
}
async function createTrackedLink(creds, productUrl, itemId, category) {
  const itemTag = ('ITEM'+clean(itemId,36).replace(/[^a-z0-9]/gi,'')).slice(0,50);
  const categoryTag = ('CAT'+clean(category,30).replace(/[^a-z0-9]/gi,'')).slice(0,50);
  const subIds = ['RADAR',itemTag,categoryTag].filter((value,index,array)=>value.length>3&&array.indexOf(value)===index).slice(0,5);
  const query = 'mutation { generateShortLink(input: { originUrl: '+JSON.stringify(productUrl)+', subIds: '+JSON.stringify(subIds)+' }) { shortLink } }';
  const result = await request(creds,query);
  const shortLink = result?.data?.generateShortLink?.shortLink;
  if (typeof shortLink !== 'string' || !shortLink.startsWith('https://')) throw new Error('shopee_short_link_missing');
  return {shortLink,subIds};
}
export default async function handler(req,res) {
  const dryRun = req.body?.dryRun === true || String(req.body?.dryRun ?? req.query?.dryRun ?? '').toLowerCase() === 'true';
  const officialOnly = req.body?.officialOnly === true || String(req.body?.officialOnly ?? req.query?.officialOnly ?? '').toLowerCase() === 'true';
  const rows = (await db.query("SELECT account_id,credentials_enc,nonce FROM marketplace_api_credentials WHERE marketplace='SHOPEE' AND status='VALIDATED'")).rows;
  // Teto configurável por rodada (Frente A): padrão 10, igual ao lote
  // anterior; excedente fica DISCOVERED para a próxima rodada, sem descarte.
  let shopeeImport = parseShopeeImportConfig();
  try { shopeeImport = parseShopeeImportConfig({ maxPerRound: await config.get(SHOPEE_MAX_PER_ROUND_CONFIG) }); } catch {}
  const totals = {accounts:rows.length,scanned:0,imported:0,duplicates:0,skipped:0,safetyBlocked:0,selected:0,failed:0,autopilotRuns:0,deferredByCap:0,revalidated:0,maxPerRound:shopeeImport.maxPerRound,preview:[],incompletePreview:[],safetyBlockedPreview:[]};
  for (const row of rows) {
    let importedForAccount = 0;
    try {
      const creds = await credentials(row);
      // Rotate a curated catalog of thousands of product, brand, intent and attribute phrases.
      // Keep each run bounded to protect Shopee quotas; expand discovery across sort modes and partner shops.
      const slot = Math.floor(Date.now()/1800000);
      const requestedDryRunKeywords = dryRun && Array.isArray(req.body?.dryRunKeywords) ? req.body.dryRunKeywords.map(value=>clean(value,80)).filter(Boolean).slice(0,6) : null;
      const selectedKeywords = requestedDryRunKeywords?.length ? requestedDryRunKeywords : officialOnly ? [] : selectShopeeKeywords(slot,6);
      const productQuery = 'query($keyword: String, $shopId: Int64, $listType: Int, $sortType: Int, $page: Int, $limit: Int, $isAMSOffer: Boolean, $isKeySeller: Boolean) { productOfferV2(keyword: $keyword, shopId: $shopId, listType: $listType, sortType: $sortType, page: $page, limit: $limit, isAMSOffer: $isAMSOffer, isKeySeller: $isKeySeller) { nodes { itemId shopId shopName shopType productName productLink offerLink imageUrl priceMin priceMax priceDiscountRate commissionRate sellerCommissionRate shopeeCommissionRate commission sales ratingStar } pageInfo { page limit hasNextPage } } }';
      const runStartedAt = Date.now();
      const canStartApiCall = () => Date.now() - runStartedAt < 30000;
      const cursorUpdates = [];
      const seen = new Map();
      const products = [];
      const shopMetadata = new Map();
      const addProducts = (nodes, discoveryKeyword, discoverySource) => {
        for (const product of list(nodes)) {
          const key = clean(product.itemId,80) || clean(product.productLink,2000) || [clean(product.shopId,80),clean(product.productName,220)].filter(Boolean).join(':');
          if (!key) continue;
          const existing = seen.get(key);
          if (existing) {
            // Merge fields from alternate discovery paths instead of dropping the richer record.
            for (const [field,value] of Object.entries(product)) {
              if (value !== null && value !== undefined && value !== '') existing[field] = value;
            }
            existing.__discoverySources = [...new Set([...(existing.__discoverySources||[]),discoverySource])];
            if (discoverySource === 'ams_keyword') existing.__isAMSOffer = true;
            continue;
          }
          // Keep every unique API result. Search relevance affects ranking only, never inclusion.
          product.__radarKeyword = discoveryKeyword;
          product.__discoverySource = discoverySource;
          product.__discoverySources = [discoverySource];
          product.__isAMSOffer = discoverySource === 'ams_keyword';
          seen.set(key,product);
          products.push(product);
        }
      };
      // Rotate sort mode hourly while keeping every selected phrase in the discovery cycle.
      let keywordsExecuted = 0;
      for (const keyword of selectedKeywords) {
        for (const sortType of [Math.floor(Date.now()/3600000)%2===0?2:5]) {
          if (!canStartApiCall()) { totals.budgetYielded = true; break; }
          const listType = sortType === 2 ? 2 : 1;
          const discoveryKey = 'keyword:'+keyword;
          const page = await getShopeeDiscoveryPage(row.account_id,discoveryKey,sortType);
          const result = await requestProductPages(creds,productQuery,{keyword,listType,sortType,page,limit:50},1);
          keywordsExecuted++;
          addProducts(result.nodes,keyword,'keyword');
          cursorUpdates.push({discoveryKey,sortType,result});
          totals.productSearchCalls = (totals.productSearchCalls||0)+result.pagesFetched;
          totals.productPagesFetched = (totals.productPagesFetched||0)+result.pagesFetched;
          if (result.hasNextPage) {
            totals.productSearchContinuations = (totals.productSearchContinuations||0)+1;
            totals.paginationIncomplete = true;
          }
        }
      }
      totals.keywordsQueried = (totals.keywordsQueried||0)+keywordsExecuted;

      // Rotate two AMS/CommissionsXtra-filtered searches per cycle. These are product offers
      // with seller-funded commission fields, the live-schema route for brand-commission items.
      const amsKeywords = selectedKeywords.filter((_,index)=>(index+slot)%3===0).slice(0,1);
      let amsKeywordsExecuted = 0;
      for (const keyword of amsKeywords) {
        if (!canStartApiCall()) { totals.budgetYielded = true; break; }
        const discoveryKey = 'ams:'+keyword;
        const page = await getShopeeDiscoveryPage(row.account_id,discoveryKey,5);
        const result = await requestProductPages(creds,productQuery,{keyword,listType:1,sortType:5,page,limit:50,isAMSOffer:true},1);
        amsKeywordsExecuted++;
        addProducts(result.nodes,keyword,'ams_keyword');
        cursorUpdates.push({discoveryKey,sortType:5,result});
        totals.amsProductSearchCalls = (totals.amsProductSearchCalls||0)+result.pagesFetched;
        totals.productPagesFetched = (totals.productPagesFetched||0)+result.pagesFetched;
        if (result.hasNextPage) {
          totals.productSearchContinuations = (totals.productSearchContinuations||0)+1;
          totals.paginationIncomplete = true;
        }
      }
      totals.amsKeywordsQueried = (totals.amsKeywordsQueried||0)+amsKeywordsExecuted;

      // Discover affiliate partner shops, then sample products from the two strongest returned shops.
      // Optional discovery failures must not block the core product search.
      const shopQuery = 'query($sortType: Int, $page: Int, $limit: Int) { shopOfferV2(sortType: $sortType, page: $page, limit: $limit) { nodes { shopId shopName commissionRate ratingStar shopType imageUrl offerLink remainingBudget sellerCommCoveRatio periodStartTime periodEndTime } pageInfo { page limit hasNextPage } } }';
      try {
        if (!canStartApiCall()) { totals.budgetYielded = true; throw new Error('RUN_BUDGET_YIELDED'); }
        const shopData = await request(creds,shopQuery,{sortType:2,page:1,limit:30});
        const shops = list(shopData.data?.shopOfferV2?.nodes);
        for (const shop of shops) {
          const shopId = clean(shop.shopId,80);
          if (shopId) shopMetadata.set(shopId,{shopType:clean(shop.shopType,80),shopName:clean(shop.shopName,160)});
        }
        totals.shopsDiscovered = (totals.shopsDiscovered||0)+shops.length;
        for (const shop of shops.slice(0,1)) {
          const shopId = clean(shop.shopId,80);
          if (!isShopeeShopId(shopId)) continue;
          try {
            const discoveryKey = 'shop:'+shopId;
            const page = await getShopeeDiscoveryPage(row.account_id,discoveryKey,2);
            if (!canStartApiCall()) { totals.budgetYielded = true; break; }
            const shopProducts = await requestProductPages(creds,productQuery,{shopId,listType:2,sortType:2,page,limit:50},1);
            addProducts(shopProducts.nodes,'loja:'+clean(shop.shopName,80),'partner_shop');
            cursorUpdates.push({discoveryKey,sortType:2,result:shopProducts});
            totals.shopProductCalls = (totals.shopProductCalls||0)+shopProducts.pagesFetched;
            totals.productPagesFetched = (totals.productPagesFetched||0)+shopProducts.pagesFetched;
            if (shopProducts.hasNextPage) {
              totals.productSearchContinuations = (totals.productSearchContinuations||0)+1;
              totals.paginationIncomplete = true;
            }
          } catch (shopProductError) {
            console.error('shopee partner shop product discovery skipped',String(shopProductError?.message||'ERROR').slice(0,80));
          }
        }
      } catch (shopError) {
        if (String(shopError?.message||'') === 'RUN_BUDGET_YIELDED') totals.budgetYielded = true;
        else { totals.shopDiscoveryUnavailable = true; console.error('shopee partner shop discovery skipped',String(shopError?.message||'ERROR').slice(0,80)); }
      }

      // Dedicated Shopee Mall pass: shopType 1 is the official-store class.
      // Star (2) and Star+ (4) are reputable preferred shops, not official brand stores.
      const officialShopQuery = 'query($page: Int, $limit: Int) { shopOfferV2(shopType: [1], sortType: 3, page: $page, limit: $limit) { nodes { shopId shopName commissionRate ratingStar shopType imageUrl offerLink } pageInfo { page limit hasNextPage } } }';
      try {
        if (!canStartApiCall()) { totals.budgetYielded = true; throw new Error('RUN_BUDGET_YIELDED'); }
        const officialShopData = await request(creds,officialShopQuery,{page:1,limit:30});
        const officialShops = list(officialShopData.data?.shopOfferV2?.nodes);
        totals.officialShopsDiscovered = (totals.officialShopsDiscovered||0)+officialShops.length;
        for (const shop of officialShops) {
          const shopId = clean(shop.shopId,80);
          if (shopId) shopMetadata.set(shopId,{shopType:'1',shopName:clean(shop.shopName,160)});
        }
        for (const shop of officialShops.slice(0,1)) {
          const shopId = clean(shop.shopId,80);
          if (!isShopeeShopId(shopId)) continue;
          try {
            const discoveryKey = 'official-shop:'+shopId;
            const page = await getShopeeDiscoveryPage(row.account_id,discoveryKey,2);
            if (!canStartApiCall()) { totals.budgetYielded = true; break; }
            const shopProducts = await requestProductPages(creds,productQuery,{shopId,listType:2,sortType:2,page,limit:50},1);
            addProducts(shopProducts.nodes,'loja oficial:'+clean(shop.shopName,80),'official_shop');
            cursorUpdates.push({discoveryKey,sortType:2,result:shopProducts});
            totals.officialShopProductCalls = (totals.officialShopProductCalls||0)+shopProducts.pagesFetched;
            totals.productPagesFetched = (totals.productPagesFetched||0)+shopProducts.pagesFetched;
            if (shopProducts.hasNextPage) {
              totals.productSearchContinuations = (totals.productSearchContinuations||0)+1;
              totals.paginationIncomplete = true;
            }
          } catch (officialProductError) {
            console.error('shopee official shop product discovery skipped',String(officialProductError?.message||'ERROR').slice(0,80));
          }
        }
      } catch (officialShopError) {
        if (String(officialShopError?.message||'') === 'RUN_BUDGET_YIELDED') totals.budgetYielded = true;
        else { totals.officialShopDiscoveryUnavailable = true; console.error('shopee official shop discovery skipped',String(officialShopError?.message||'ERROR').slice(0,80)); }
      }

      // Campaigns are discovery intelligence, not product offers: never publish a campaign as if it were a priced item.
      const campaignQuery = 'query($sortType: Int, $page: Int, $limit: Int) { shopeeOfferV2(sortType: $sortType, page: $page, limit: $limit) { nodes { commissionRate imageUrl offerLink originalLink offerName offerType categoryId collectionId periodStartTime periodEndTime } pageInfo { page limit hasNextPage } } }';
      try {
        if (!canStartApiCall()) { totals.budgetYielded = true; throw new Error('RUN_BUDGET_YIELDED'); }
        const campaignData = await request(creds,campaignQuery,{sortType:1,page:1,limit:30});
        const campaigns = list(campaignData.data?.shopeeOfferV2?.nodes);
        const nowSeconds = Math.floor(Date.now()/1000);
        totals.campaignsDiscovered = (totals.campaignsDiscovered||0)+campaigns.filter(item=>(!Number(item.periodStartTime)||Number(item.periodStartTime)<=nowSeconds)&&(!Number(item.periodEndTime)||Number(item.periodEndTime)>=nowSeconds)).length;
      } catch (campaignError) {
        if (String(campaignError?.message||'') === 'RUN_BUDGET_YIELDED') totals.budgetYielded = true;
        else { totals.campaignDiscoveryUnavailable = true; console.error('shopee campaign discovery skipped',String(campaignError?.message||'ERROR').slice(0,80)); }
      }

      // The live Brazil GraphQL schema exposes only deprecated brandOffer; brandOfferV2
      // is not a Query field for these credentials. Do not call the deprecated endpoint.
      totals.brandOfferDiscoveryUnavailable = true;
      totals.brandOfferDiscoveryReason = 'brand_offer_v2_not_exposed_by_live_brazil_schema';
      // Preserve API shop classification on each product when the partner-shop feed identifies it.
      // Only explicit MALL/OFFICIAL classifications count as verified official-store signals.
      for (const product of products) {
        const shop = shopMetadata.get(clean(product.shopId,80));
        const productTypes = shopTypeCodes(product.shopType);
        const shopTypes = shopTypeCodes(shop?.shopType);
        const types = productTypes.length ? productTypes : shopTypes;
        if (types.length) {
          product.__shopType = types.join(',');
          product.__isOfficialShop = types.includes(1); // 1 = Shopee Mall (official brand store)
          product.__isPreferredShop = types.includes(2) || types.includes(4); // Star / Star+
        }
      }
      totals.officialShopProductsDiscovered = (totals.officialShopProductsDiscovered||0)+products.filter(x=>x.__isOfficialShop).length;
      totals.scanned += products.length;
      if (dryRun) {
        totals.discoveryItemsPreview = (totals.discoveryItemsPreview||0)+products.length;
      } else {
        const discoveryStats = await persistShopeeDiscoveryItems(row.account_id,products);
        totals.discoveryItemsStored = (totals.discoveryItemsStored||0)+discoveryStats.stored;
        totals.incompleteStored = (totals.incompleteStored||0)+discoveryStats.incomplete;
        totals.safetyBlocked += discoveryStats.blocked;
        totals.skipped += discoveryStats.incomplete+discoveryStats.blocked;
        totals.incompletePreview.push(...discoveryStats.incompletePreview);
        totals.safetyBlockedPreview.push(...discoveryStats.safetyBlockedPreview);
        for (const cursor of cursorUpdates) await saveShopeeDiscoveryPage(row.account_id,cursor.discoveryKey,cursor.sortType,cursor.result);
      }
      // Safe catalog-only mode: persist discovery metadata without creating offers or triggering autopilot/publication.
      if (officialOnly) {
        if (!dryRun) await db.query("UPDATE marketplace_api_credentials SET last_checked_at=now(),last_error='',updated_at=now() WHERE account_id=$1 AND marketplace='SHOPEE'",[row.account_id]);
        totals.officialOnlyCompleted = (totals.officialOnlyCompleted||0)+1;
        continue;
      }
      if (!dryRun) await db.query(`UPDATE affiliate_discovery_items SET processing_status='DISCOVERED',processing_error='MASTER_RULE_REPROCESS',last_seen_at=now() WHERE account_id=$1 AND marketplace='SHOPEE' AND kind='PRODUCT' AND (processing_status='BLOCKED' OR (processing_status='INCOMPLETE' AND NULLIF(trim(title),'') IS NOT NULL AND price_cents>0 AND product_url LIKE 'https://%' AND affiliate_url LIKE 'https://%'))`,[row.account_id]);
      const processingRows = dryRun ? [] : (await db.query(
        `SELECT external_id,raw_data FROM affiliate_discovery_items
         WHERE account_id=$1 AND marketplace='SHOPEE' AND kind='PRODUCT'
           AND processing_status IN ('DISCOVERED','FAILED')
         ORDER BY sales_count DESC NULLS LAST, rating DESC NULLS LAST,
           CASE WHEN raw_data->>'isOfficialShop'='true' OR raw_data->>'shopType' ~ '(^|,)1(,|$)' THEN 1 ELSE 0 END DESC,
           commission_rate DESC NULLS LAST, first_seen_at,external_id LIMIT $2`,
        [row.account_id, shopeeImport.maxPerRound]
      )).rows;
      const processingProducts = dryRun ? products : processingRows.map(item=>({...item.raw_data,__inventoryExternalId:item.external_id}));
      totals.processingBatch = (totals.processingBatch||0)+processingProducts.length;
      const cats = (await db.query('SELECT id,name FROM categories WHERE account_id=$1',[row.account_id])).rows;
      const candidates = [];
      for (const p of processingProducts) {
        const title = clean(p.productName || p.name,220);
        const productUrl = httpsUrl(p.productLink || p.originalUrl,2000) || '';
        const affiliateUrl = httpsUrl(p.offerLink || p.url,2000) || '';
        const imageUrl = directImageUrl(p.imageUrl) ? p.imageUrl : '';
        const price = Number(p.priceMin ?? p.price);
        const rateRaw = Number(p.priceDiscountRate ?? p.discountRate);
        const discoveryExternalId = p.__inventoryExternalId || clean(p.itemId,80) || productUrl || [clean(p.shopId,80),title].filter(Boolean).join(':');
        const discountRate = Number.isFinite(rateRaw) && rateRaw > 0 ? (rateRaw < 1 ? rateRaw : rateRaw/100) : 0;
        const currentPrice = Number.isFinite(price) && price>0 ? Math.round(price*100) : 0;
        const commission = Number(p.commissionRate);
        const missingFields = [];
        if (!title) missingFields.push('title');
        if (!productUrl) missingFields.push('productUrl');
        if (!affiliateUrl) missingFields.push('affiliateUrl');
        if (!currentPrice) missingFields.push('priceMin');
        if (missingFields.length) {
          totals.skipped++;
          totals.incompletePreview.push({itemId:clean(p.itemId || discoveryExternalId,80),title,shopId:clean(p.shopId,80),shopName:clean(p.shopName,160),discoverySource:(p.__discoverySources||[p.__discoverySource]).join(','),discoveryKeyword:clean(p.__radarKeyword,80),missingFields,priceMin:p.priceMin??p.price??null,commissionRate:p.commissionRate??null});
          if (!dryRun && discoveryExternalId) await db.query(
            "UPDATE affiliate_discovery_items SET processing_status='INCOMPLETE',processed_at=now(),processing_error=$3 WHERE account_id=$1 AND marketplace='SHOPEE' AND kind='PRODUCT' AND external_id=$2 AND processing_status IN ('DISCOVERED','FAILED')",
            [row.account_id,discoveryExternalId,missingFields.join(',')]
          );
          continue;
        }

        const sales = Math.max(0, Number(p.sales) || 0);
        const commissionPercent = commission <= 1 ? commission * 100 : commission;
        const ratingRaw = Number(p.ratingStar ?? p.rating);
        const rating = Number.isFinite(ratingRaw) && ratingRaw > 0 ? (ratingRaw > 5 ? ratingRaw / 20 : ratingRaw) : null;
        const classified = classifyProduct({title});
        // Ranking: vendas, nota, loja oficial e oportunidade comercial.
        // Vendas não são quantidade de avaliações; os sinais permanecem separados.
        const reasons = [];
        const shopTypes = shopTypeCodes(p.shopType || p.__shopType);
        const isOfficialShop = p.isOfficialShop === true || p.__isOfficialShop === true || shopTypes.includes(1);
        const isPreferredShop = p.isPreferredShop === true || p.__isPreferredShop === true || shopTypes.includes(2) || shopTypes.includes(4);
        let score = 20;
        score += Math.min(12, discountRate * 24);
        score += Math.min(8, commissionPercent * 0.6);
        score += sales > 0 ? Math.min(24, Math.log10(sales + 1) * 6) : 0;
        score += rating === null ? -2 : rating >= 4.9 ? 20 : rating >= 4.7 ? 18 : rating >= 4.5 ? 15 : rating >= 4.0 ? 10 : rating >= 3.5 ? 4 : -10;
        if (isOfficialShop) { score += 12; reasons.push('loja oficial Shopee Mall identificada pela API'); }
        else if (isPreferredShop) { score += 4; reasons.push('loja Preferida/Star identificada pela API'); }
        score += title.length >= 18 ? 3 : 0;
        score += classified.confidence >= 0.8 ? 8 : classified.confidence >= 0.5 ? 0 : -12;
        const keywordQualityPenalty = getShopeeKeywordQualityPenalty(title,p.__radarKeyword);
        score += keywordQualityPenalty;
        score += productUrl && affiliateUrl && imageUrl ? 6 : 0;
        score = Math.max(0, Math.min(100, Math.round(score)));
        if (discountRate > 0) reasons.push('desconto anunciado pela API (não confirmado por histórico)');
        if (commissionPercent > 0) reasons.push('comissão informada pela Shopee');
        if (sales > 0) reasons.push('vendas informadas pela Shopee: ' + sales);
        if (rating !== null) reasons.push('avaliação média Shopee: ' + rating.toFixed(1) + '/5');
        if (classified.confidence < 0.5) reasons.push('classificação incerta: exige revisão');
        if (keywordQualityPenalty < 0) reasons.push('produto acessório rebaixado em busca de produto principal');
        if (productUrl && affiliateUrl && imageUrl) reasons.push('link, link de afiliado e imagem presentes');
        // Anti-repetição multi-dia (Frente A): fingerprint sem o dia — o
        // mesmo produto/loja não vira oferta nova nem reposta no dia
        // seguinte; a revalidação de preço oficial acontece na existente.
        const fp = await fingerprint({source:'SHOPEE',externalId:clean(p.itemId,80),productUrl,title,sellerId:clean(p.shopId,80),sellerName:clean(p.shopName,160),currentPrice,variant:p.modelName||p.itemGroupId||''},{stableAcrossDays:true});
        const category = cats.find(c=>c.name.toLowerCase()===String(classified.category||'').toLowerCase()) || cats.find(c=>c.name.toLowerCase().includes('gerais'));
        candidates.push({p,title,productUrl,affiliateUrl,imageUrl,currentPrice,commissionPercent,discountRate,sales,rating,isOfficialShop,isPreferredShop,score,reasons,fp,classified,category,id:clean(p.itemId,80),discoveryExternalId,merchantId:clean(p.shopId,80),merchantName:clean(p.shopName,160)});
      }

      // Rank the full candidate batch first; the cap applies only after comparison and duplicate checks.
      const salesTier = value => value >= 1000 ? 3 : value >= 100 ? 2 : value >= 20 ? 1 : 0;
      candidates.sort((a,b) => salesTier(b.sales)-salesTier(a.sales) || b.score-a.score || b.sales-a.sales || (Number(b.isOfficialShop)-Number(a.isOfficialShop)) || (b.rating||0)-(a.rating||0) || b.commissionPercent-a.commissionPercent || a.currentPrice-b.currentPrice || a.title.localeCompare(b.title,'pt-BR'));
      // Priority only: retain the complete candidate set, including low-volume and accessory matches.
      // Teto por rodada (Frente A) aplicado após o ranking: o excedente é
      // adiado (segue DISCOVERED), nunca descartado nem importado em rajada.
      const importPlan = planShopeeImport(candidates, shopeeImport);
      const selectedCandidates = importPlan.accepted;
      totals.selected += selectedCandidates.length;
      totals.deferredByCap += importPlan.deferred.length;
      totals.duplicates += importPlan.duplicatesInRound;
      totals.candidatesRetained = (totals.candidatesRetained || 0) + selectedCandidates.length;
      if (dryRun) {
        totals.preview.push(...selectedCandidates.map(candidate => ({itemId:clean(candidate.p.itemId,80),title:candidate.title,category:candidate.classified.category,subcategory:candidate.classified.subcategory,adultProduct:isAdultProduct({title:candidate.title,category:candidate.classified.category,subcategory:candidate.classified.subcategory,tags:candidate.classified.tags}),confidence:candidate.classified.confidence,score:candidate.score,sales:candidate.sales,rating:candidate.p.ratingStar==null?null:Number(candidate.p.ratingStar),isOfficialShop:candidate.p.__isOfficialShop===true,shopType:candidate.p.__shopType||null,commissionPercent:candidate.commissionPercent,discountRate:candidate.discountRate,shopId:clean(candidate.p.shopId,80),shopName:clean(candidate.p.shopName,160),price:candidate.currentPrice/100,discoverySource:(candidate.p.__discoverySources||[candidate.p.__discoverySource]).join(','),discoveryKeyword:clean(candidate.p.__radarKeyword,80)})));
        continue;
      }
      for (const candidate of selectedCandidates) {
        if (!canStartApiCall()) { totals.budgetYielded = true; break; }
        await pause(250);
        const {p,title,productUrl,affiliateUrl,imageUrl,currentPrice,score,fp,classified,category,reasons,discoveryExternalId} = candidate;
        // Sex shop products follow the same automatic quality and validation flow as other categories.
        // Adult classification is descriptive only; it must not create a manual-review gate.
        const adultReviewRequired = false;
        const exists = await db.query('SELECT id,current_price,original_price,status FROM offers WHERE account_id=$1 AND fingerprint=$2 LIMIT 1',[row.account_id,fp]);
        if (exists.rows.length) {
          const existing = exists.rows[0];
          if (imageUrl) {
            await db.query("UPDATE offers SET image_url=$1,updated_at=now() WHERE id=$2 AND account_id=$3 AND source='SHOPEE' AND status IN ('PENDING','APPROVED','PUBLISHED')",[imageUrl,existing.id,row.account_id]);
            await db.query("UPDATE publications SET image_url=$1 WHERE account_id=$2 AND offer_id=$3 AND status IN ('READY','RETRY')",[imageUrl,row.account_id,existing.id]);
          }
          // Anti-repetição sem quebrar o preço oficial: produto conhecido
          // revalida na oferta existente — preço atualiza para o oficial de
          // agora e entra histórico OFFICIAL_API novo (gate ≤24h intacto),
          // sem criar oferta/publicação nova. REJECTED (override humano) e
          // DUPLICATE_MERGED não são tocados; status nunca muda aqui
          // (ARCHIVED revalidada volta só pelo ranking do autopilot).
          if (!['REJECTED','DUPLICATE_MERGED'].includes(String(existing.status||'').toUpperCase())) {
            if (Number(existing.current_price)!==currentPrice || existing.original_price!==null) {
              await db.query("UPDATE offers SET current_price=$1,original_price=NULL,discount_percent=0,updated_at=now() WHERE id=$2 AND account_id=$3 AND source='SHOPEE' AND status NOT IN ('REJECTED','DUPLICATE_MERGED')",[currentPrice,existing.id,row.account_id]);
            }
            const revalidated = await db.query("INSERT INTO offer_price_history(id,account_id,offer_id,price,original_price,source_type,source_reference,verified_at) SELECT $1,$2,$3,$4,NULL,'OFFICIAL_API',$5,now() WHERE NOT EXISTS(SELECT 1 FROM offer_price_history WHERE account_id=$2 AND offer_id=$3 AND source_type='OFFICIAL_API' AND verified_at>now()-interval '24 hours' AND price=$4 AND original_price IS NULL) RETURNING id",[crypto.randomUUID(),row.account_id,existing.id,currentPrice,'SHOPEE:'+clean(p.itemId,80)]);
            if (revalidated.rows.length) totals.revalidated++;
          }
          await db.query(
            "UPDATE affiliate_discovery_items SET processing_status='DUPLICATE',processed_at=now(),offer_id=$3,processing_error='' WHERE account_id=$1 AND marketplace='SHOPEE' AND kind='PRODUCT' AND external_id=$2",
            [row.account_id,discoveryExternalId,existing.id]
          );
          totals.duplicates++; continue;
        }
        let trackedAffiliateUrl = affiliateUrl;
        let subIdNote = 'sub_ids_generation_failed';
        try {
          const tracked = await createTrackedLink(creds,productUrl,p.itemId,category?.name||classified.category||'GERAIS');
          trackedAffiliateUrl = tracked.shortLink;
          subIdNote = 'shopee_sub_ids='+tracked.subIds.join(',');
        } catch (linkError) {
          console.error('shopee tracked link fallback',String(linkError?.message||'ERROR').slice(0,80));
        }
        // Do not fabricate an original price from the advertised discount. Until historical evidence exists,
        // store no original price and publish no unverified % OFF.
        const originalPrice = null;
        const discount = 0;
        const promo = formatPromo({title,source:'SHOPEE',category:category?.name||'',currentPrice,originalPrice:0,affiliateUrl:trackedAffiliateUrl,imageUrl});
        // Modelo automático (2026-12-26): oferta Shopee nasce PENDING e a
        // aprovação é automática por ranking dentro do freio (enqueueMatches)
        // com preço oficial ≤24h; VALIDATED é só validação técnica.
        const offerId = crypto.randomUUID();
        const inserted = await db.query("INSERT INTO offers(id,account_id,title,source,original_price,current_price,category_id,affiliate_url,image_url,product_url,coupon_url,coupon_code,discount_percent,score,status,message,fingerprint,validation_status,imported_by,storefront_visible) VALUES($1,$2,$3,'SHOPEE',$4,$5,$6,$7,$8,$9,NULL,NULL,$10,$11,$14,$12,$13,$15,$16,false) ON CONFLICT DO NOTHING RETURNING id",[offerId,row.account_id,title,originalPrice,currentPrice,category?.id||null,trackedAffiliateUrl,imageUrl,productUrl,discount,score,promo.message,fp,'PENDING',adultReviewRequired?'NEEDS_REVIEW':'VALIDATED',adultReviewRequired?'SEX_SHOP_MANUAL_REVIEW':'AUTO']);
        if (!inserted.rows.length) {
          const conflict = await db.query('SELECT id FROM offers WHERE account_id=$1 AND fingerprint=$2 LIMIT 1',[row.account_id,fp]);
          await db.query(
            "UPDATE affiliate_discovery_items SET processing_status='DUPLICATE',processed_at=now(),offer_id=$3,processing_error='' WHERE account_id=$1 AND marketplace='SHOPEE' AND kind='PRODUCT' AND external_id=$2",
            [row.account_id,discoveryExternalId,conflict.rows[0]?.id||null]
          );
          totals.duplicates++; continue;
        }
        try {
          await db.query("INSERT INTO offer_price_history(id,account_id,offer_id,price,original_price,source_type,source_reference,verified_at) VALUES($1,$2,$3,$4,$5,'OFFICIAL_API',$6,now())",[crypto.randomUUID(),row.account_id,offerId,currentPrice,originalPrice,'SHOPEE:'+clean(p.itemId,80)]);
          const scoreReason = 'radar_score='+score+'; '+reasons.join('; ')+'; '+subIdNote;
          await db.query('UPDATE offers SET subcategory=$1,classification_tags=$2::jsonb,classification_confidence=$3,classification_status=$4,classification_reason=$5,source_category=$6 WHERE id=$7 AND account_id=$8',[classified.subcategory,JSON.stringify(classified.tags||[]),classified.confidence||0,(classified.needsReview||adultReviewRequired)?'REVIEW':'AUTO',(adultReviewRequired?'adult_product_requires_manual_review; ':'')+(classified.reason||'official_shopee_api')+'; '+scoreReason+'; discovery_keyword='+clean(p.__radarKeyword,80),null,offerId,row.account_id]);
          await db.query(
            "UPDATE affiliate_discovery_items SET processing_status='IMPORTED',processed_at=now(),offer_id=$3,processing_error='',category_slug=$4 WHERE account_id=$1 AND marketplace='SHOPEE' AND kind='PRODUCT' AND external_id=$2",
            [row.account_id,discoveryExternalId,offerId,category?.name||classified.category||null]
          );
          totals.imported++; importedForAccount++;
        } catch (e) {
          await db.query("UPDATE offers SET status='PENDING',validation_status='NEEDS_REVIEW' WHERE id=$1 AND account_id=$2",[offerId,row.account_id]);
          await db.query(
            "UPDATE affiliate_discovery_items SET processing_status='FAILED',processing_error=$3 WHERE account_id=$1 AND marketplace='SHOPEE' AND kind='PRODUCT' AND external_id=$2",
            [row.account_id,discoveryExternalId,clean(e?.message||'offer_import_failed',160)]
          );
          totals.failed++;
        }
      }
      if (!dryRun) {
        const pending = await db.query(
          "SELECT count(*)::int AS count FROM affiliate_discovery_items WHERE account_id=$1 AND marketplace='SHOPEE' AND kind='PRODUCT' AND processing_status IN ('DISCOVERED','FAILED')",
          [row.account_id]
        );
        totals.pendingInventory = (totals.pendingInventory||0)+(Number(pending.rows[0]?.count)||0);
      }

      // Reconcile a small number of previously queued Shopee offers by their exact item ID.
      // Search results are accepted only when the official API returns the same item ID.
      const staleOffers = (await db.query(`
        SELECT o.id,o.title,o.product_url,o.current_price,o.affiliate_url
        FROM offers o
        WHERE o.account_id=$1 AND o.source='SHOPEE' AND o.status IN ('APPROVED','PUBLISHED')
          AND o.validation_status='VALIDATED'
          AND EXISTS(SELECT 1 FROM publications p WHERE p.account_id=o.account_id AND p.offer_id=o.id
            AND p.status IN ('RETRY','FAILED') AND p.external_message_id IS NULL
            AND (p.error_message ILIKE '%preço oficial%' OR p.error_message ILIKE '%validação oficial%'))
          AND NOT EXISTS(SELECT 1 FROM offer_price_history h WHERE h.account_id=o.account_id AND h.offer_id=o.id
            AND h.source_type='OFFICIAL_API' AND h.verified_at>now()-interval '24 hours'
            AND h.price=o.current_price AND h.original_price IS NOT DISTINCT FROM o.original_price
            AND h.verified_at=(SELECT max(h2.verified_at) FROM offer_price_history h2
              WHERE h2.account_id=h.account_id AND h2.offer_id=h.offer_id AND h2.source_type='OFFICIAL_API'))
        ORDER BY o.updated_at,o.id LIMIT 1
      `,[row.account_id])).rows;
      const reconcileQuery = 'query($keyword: String, $sortType: Int, $page: Int, $limit: Int) { productOfferV2(keyword: $keyword, sortType: $sortType, page: $page, limit: $limit) { nodes { itemId productName productLink offerLink imageUrl priceMin } } }';
      for (const stale of staleOffers) {
        if (!canStartApiCall()) { totals.budgetYielded = true; break; }
        try {
          const parts = new URL(stale.product_url).pathname.split('/').filter(Boolean);
          const itemId = parts[parts.length-1];
          if (!isShopeeItemId(itemId)) continue;
          const found = list((await request(creds,reconcileQuery,{keyword:clean(stale.title,120),sortType:5,page:1,limit:50})).data?.productOfferV2?.nodes)
            .find(product=>String(product.itemId)===itemId);
          const livePrice = Math.round(Number(found?.priceMin)*100);
          const liveImage = directImageUrl(found?.imageUrl) ? found.imageUrl : '';
          if (!found || !Number.isSafeInteger(livePrice) || livePrice<=0 || !liveImage) continue;
          const affiliate = httpsUrl(found.offerLink,2000) || stale.affiliate_url;
          await cacheOfferImage({imageUrl:liveImage,accountId:row.account_id,offerId:stale.id},db);
          const promo = formatPromo({title:stale.title,source:'SHOPEE',currentPrice:livePrice,originalPrice:0,affiliateUrl:affiliate,imageUrl:liveImage});
          await db.query("UPDATE offers SET current_price=$1,original_price=NULL,discount_percent=0,affiliate_url=$2,image_url=$3,message=$4,updated_at=now() WHERE id=$5 AND account_id=$6 AND source='SHOPEE'",[livePrice,affiliate,liveImage,promo.message,stale.id,row.account_id]);
          await db.query("INSERT INTO offer_price_history(id,account_id,offer_id,price,original_price,source_type,source_reference,verified_at) SELECT $1,$2,$3,$4,NULL,'OFFICIAL_API',$5,now() WHERE NOT EXISTS(SELECT 1 FROM offer_price_history WHERE account_id=$2 AND offer_id=$3 AND source_type='OFFICIAL_API' AND verified_at>now()-interval '24 hours' AND price=$4 AND original_price IS NULL)",[crypto.randomUUID(),row.account_id,stale.id,livePrice,'SHOPEE:'+itemId]);
          await db.query("UPDATE publications SET status='RETRY',attempts=0,error_message=NULL,next_attempt_at=now(),image_url=$3,image_storage_key=(SELECT image_storage_key FROM offers WHERE id=$2 AND account_id=$1),dispatch_token=NULL,telegram_connection_id=NULL WHERE account_id=$1 AND offer_id=$2 AND status IN ('RETRY','FAILED') AND external_message_id IS NULL AND (error_message ILIKE '%preço oficial%' OR error_message ILIKE '%validação oficial%')",[row.account_id,stale.id,liveImage]);
          totals.reconciled = (totals.reconciled||0)+1;
        } catch(error) {
          console.error('shopee price reconciliation skipped',String(error?.message||error?.code||'ERROR').slice(0,80));
        }
      }
      await db.query("UPDATE marketplace_api_credentials SET last_checked_at=now(),last_error='',updated_at=now() WHERE account_id=$1 AND marketplace='SHOPEE'",[row.account_id]);
      // Autopilot/publication dispatch is intentionally disabled; ingestion remains independent.
    } catch (e) {
      totals.failed++;
      const code = String(e?.message||'').slice(0,100);
      if (!dryRun) await db.query("UPDATE marketplace_api_credentials SET last_error=$2,updated_at=now() WHERE account_id=$1 AND marketplace='SHOPEE'",[row.account_id,code]);
      console.error('shopee ingestion failed',code);
    }
  }
  return res.json({ok:totals.failed===0,dryRun,publicationEnabled:!dryRun,...totals,note:dryRun?'Prévia somente leitura: nenhum link foi criado, nenhuma oferta foi gravada e nenhuma publicação foi acionada.':'A importação e a fila são automáticas; somente produtos com preço/desconto, imagem, link de afiliado e comissão válidos entram no fluxo. Publicação depende das regras e destinos ativos da conta.'});
}