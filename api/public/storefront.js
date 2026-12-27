import { db } from 'lib/radar-db.js';
import {hydrateImages} from 'lib/offer-images.js';
import {createKeyedRateLimiter,enforcePublicRateLimit} from 'lib/security.js';
const limiter=createKeyedRateLimiter({windowMs:60_000,max:120});

export const access='public';
export const methods=['GET'];

export default async function(req,res){
  if(!enforcePublicRateLimit(limiter,req,res))return;
  const slug=String(req.query.slug||'').trim().slice(0,100);
  if(!slug)return res.status(400).json({error:'Vitrine não informada.'});
  const a=(await db.query("SELECT a.id,a.name,a.slug,s.title,s.description,s.logo_url AS \"logoUrl\",s.primary_color AS \"primaryColor\" FROM accounts a JOIN storefront_settings s ON s.account_id=a.id WHERE a.slug=$1 AND a.status='ACTIVE' AND s.published=true",[slug])).rows[0];
  if(!a)return res.status(404).json({error:'Vitrine indisponível.'});
  const offers=(await db.query("SELECT id,title,source,current_price AS \"currentPrice\",original_price AS \"originalPrice\",image_url AS \"imageUrl\",image_storage_key AS \"imageStorageKey\",affiliate_url AS \"affiliateUrl\",discount_percent AS \"discountPercent\" FROM offers WHERE account_id=$1 AND storefront_visible=true AND status IN ('APPROVED','PUBLISHED') AND EXISTS (SELECT 1 FROM offer_price_history ph WHERE ph.account_id=offers.account_id AND ph.offer_id=offers.id AND ph.source_type='OFFICIAL_API' AND ph.verified_at>=now()-interval '24 hours' AND ph.verified_at<=now() AND ph.original_price IS NOT NULL AND ph.price=offers.current_price AND ph.original_price=offers.original_price AND ph.verified_at=(SELECT MAX(ph2.verified_at) FROM offer_price_history ph2 WHERE ph2.account_id=offers.account_id AND ph2.offer_id=offers.id AND ph2.source_type='OFFICIAL_API')) ORDER BY created_at DESC LIMIT 100",[a.id])).rows;
  res.setHeader('Cache-Control','public, max-age=60');
  return res.json({store:a,offers:await hydrateImages(offers,{publicAccess:true})});
}