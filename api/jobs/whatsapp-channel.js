import { config } from 'hatchable';
import { db } from 'lib/radar-db.js';
import { eligiblePublication, claimPublication } from 'lib/delivery.js';
import { publicationPrioritySql, discoveryPriorityJoin } from 'lib/publication-priority.js';
import { sendWhatsAppChannelText } from 'lib/whatsapp-channel.js';
import { cacheOfferImage } from 'lib/offer-images.js';
import { formatPromo } from 'lib/promo-message.js';
import { trackingUrl, applyTrackingToMessage } from 'lib/tracking-link.js';
import { loadPilotConfig } from 'lib/pilot.js';
import { pilotTurnLimit } from 'lib/pilot-core.js';
import { WHATSAPP_CHANNEL_ENABLED_CONFIG } from 'lib/whatsapp-destination-core.js';
import { loadDispatchRecheckConfig, planDispatchRecheck } from 'lib/offer-expiry.js';

export const access = 'scheduler';
export const methods = ['POST'];
const clean = (value, max = 300) => String(value ?? '').trim().slice(0, max);

export default async function(req, res) {
  // Alinhamento GROUP × CHANNEL (Frente A): este entregador só atende
  // CHANNEL e só roda com o flag do canal ligado (produtor usa a mesma
  // regra); GROUP é entregue pela ponte n8n. Sem flag, nada é claimado.
  // Modo piloto limita o turno; dry-run é prévia sem claim/envio.
  const pilot = await loadPilotConfig();
  let channelEnabled = false;
  try { channelEnabled = String(await config.get(WHATSAPP_CHANNEL_ENABLED_CONFIG) ?? '').trim().toLowerCase() === 'true'; } catch {}
  const dryRun = req.body?.dryRun === true || pilot.mode === 'dry-run';
  if (!channelEnabled && !dryRun) {
    return res.json({ processed: 0, published: 0, failed: 0, unconfirmed: 0, waitingConnection: 0, channelEnabled: false, reason: 'CHANNEL_NOT_ENABLED' });
  }
  const turnLimit = Math.max(1, pilotTurnLimit(14, pilot));
  const origin = String(await config.get('public_app_url') || 'https://radar-promo-brasil.hatchable.site').replace(/\/$/, '');
  const rows = (await db.query(`
    SELECT p.id, p.content_type AS "contentType", p.account_id AS "accountId",
      p.message, p.attempts, p.offer_id AS "offerId", p.image_url AS "imageUrl",
      COALESCE(p.image_storage_key,o.image_storage_key) AS "imageStorageKey",
      o.image_url AS "offerImageUrl", o.title AS "offerTitle", o.source,
      o.current_price AS "currentPrice", o.original_price AS "originalPrice",
      o.affiliate_url AS "affiliateUrl", o.coupon_code AS "couponCode", o.coupon_url AS "couponUrl",
      c.name AS "category", d.raw_data AS "promoMetadata", g.external_id AS "groupExternalId"
    FROM publications p
    LEFT JOIN offers o ON o.id=p.offer_id AND o.account_id=p.account_id
    ${discoveryPriorityJoin('o','d')}
    LEFT JOIN categories c ON c.id=o.category_id AND c.account_id=o.account_id
    JOIN promo_groups g ON g.id=p.group_id AND g.account_id=p.account_id
    WHERE p.status IN ('READY','RETRY')
      AND (p.next_attempt_at IS NULL OR p.next_attempt_at<=now())
      AND g.status='ACTIVE' AND g.platform='WHATSAPP'
      AND g.whatsapp_destination_type='CHANNEL'
      AND NULLIF(trim(g.external_id),'') IS NOT NULL
      AND ${eligiblePublication}
    ORDER BY ${publicationPrioritySql('p','o','d')} DESC,p.created_at
    LIMIT ${turnLimit}
  `)).rows;
  if (dryRun) {
    return res.json({ dryRun: true, sideEffects: false, channelEnabled, pilot: { mode: pilot.mode, maxPerTurn: pilot.maxPerTurn }, wouldDeliverThisTurn: rows.length, processed: 0, published: 0, failed: 0, unconfirmed: 0, waitingConnection: 0 });
  }
  let processed = 0, published = 0, failed = 0, unconfirmed = 0, waitingConnection = 0;
  for (const item of rows) {
    const claim = await claimPublication(db, item.id, item.accountId);
    if (!claim) continue;
    // DISPATCHING velho não entrega (decisão de Emerson, 2026-12-27):
    // rechecagem block antes do envio, igual ao Telegram.
    if (item.offerId) {
      const fresh = (await db.query(`
        SELECT o.status AS "offerStatus", o.created_at AS "offerCreatedAt",
          (SELECT max(ph.verified_at) FROM offer_price_history ph
            WHERE ph.account_id=o.account_id AND ph.offer_id=o.id
              AND ph.source_type='OFFICIAL_API' AND ph.verified_at IS NOT NULL
              AND ph.price=o.current_price
              AND ph.original_price IS NOT DISTINCT FROM o.original_price) AS "lastOfficialVerifiedAt"
        FROM offers o WHERE o.id=$1 AND o.account_id=$2`, [item.offerId, item.accountId])).rows[0];
      const recheck = planDispatchRecheck({ offerId: item.offerId, ...fresh }, await loadDispatchRecheckConfig());
      if (recheck.action === 'defer') {
        await db.query("UPDATE publications SET status='RETRY',attempts=GREATEST(attempts-1,0),next_attempt_at=now()+interval '1 hour',dispatch_token=<redacted>,error_message=$3 WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=<redacted>",
          [item.id, item.accountId, 'DISPATCH_RECHECK_STALE: ' + recheck.reason, claim.dispatchToken]);
        continue;
      }
    }
    processed++;
    try {
      const originalLink = String(item.affiliateUrl || '').trim();
      const trackedLink = trackingUrl(origin, item.id) || originalLink;
      let message = item.contentType === 'MESSAGE' ? String(item.message || '').trim() : formatPromo({
        title: item.offerTitle, source: item.source, category: item.category,
        currentPrice: Number(item.currentPrice) || 0, originalPrice: Number(item.originalPrice) || 0,
        affiliateUrl: trackedLink, couponCode: item.couponCode, couponUrl: item.couponUrl, promoMetadata: item.promoMetadata
      }).message;
      if (item.contentType === 'MESSAGE' && originalLink) {
        message = applyTrackingToMessage(message, originalLink, trackedLink);
      }
      const couponUrl = String(item.couponUrl || '').trim();
      if (item.couponCode && couponUrl && !message.includes(couponUrl)) {
        message += String.fromCharCode(10, 10) + '🎟️ Cupom: ' + String(item.couponCode).trim() + String.fromCharCode(10) + 'Resgate: ' + couponUrl;
      }
      let imageUrl='';
      if(item.contentType!=='MESSAGE'&&(item.imageStorageKey||item.imageUrl||item.offerImageUrl)){
        try{imageUrl=String(await cacheOfferImage({...item,imageUrl:item.imageUrl||item.offerImageUrl},db)||'').trim();}
        catch(mediaError){
          if(!String(mediaError?.code||'').startsWith('MEDIA_'))throw mediaError;
          console.warn('whatsapp media unavailable; using text fallback',item.id,String(mediaError?.code||'MEDIA_ERROR').slice(0,60));
        }
      }
      const result = await sendWhatsAppChannelText({ channel: item.groupExternalId, message, publicationId: item.id, imageUrl });
      if (result.status === 'WAITING_CONFIRMATION') {
        await db.query("UPDATE publications SET status='WAITING_CONFIRMATION',error_message=$3 WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$4",
          [item.id, item.accountId, 'Entrega incerta no Canal do WhatsApp. Confira o canal antes de reenviar.', claim.dispatchToken]);
        unconfirmed++;
      } else {
        await db.query("UPDATE publications SET status='PUBLISHED',published_at=now(),error_message=NULL,external_message_id=$3 WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$4",
          [item.id, item.accountId, clean(result.externalMessageId || ''), claim.dispatchToken]);
        published++;
      }
    } catch (error) {
      const code = String(error?.code || '');
      const status = code === 'SETUP_REQUIRED' || code === 'WHATSAPP_API_UNAVAILABLE' ? 'WAITING_CONNECTION' : (Number(item.attempts || 0) < 3 ? 'RETRY' : 'FAILED');
      const message = status === 'WAITING_CONNECTION'
        ? 'Configure a API do Canal do WhatsApp e valide a conexão antes de ativar a publicação.'
        : clean(error?.message || 'Falha ao publicar no Canal do WhatsApp.');
      await db.query("UPDATE publications SET status=$3,error_message=$4,next_attempt_at=now()+interval '15 minutes' WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$5",
        [item.id, item.accountId, status, message, claim.dispatchToken]);
      if (status === 'WAITING_CONNECTION') waitingConnection++; else failed++;
    }
  }
  return res.json({ processed, published, failed, unconfirmed, waitingConnection });
}