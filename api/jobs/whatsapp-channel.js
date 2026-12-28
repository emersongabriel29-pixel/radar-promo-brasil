import { config } from 'hatchable';
import { db } from 'lib/radar-db.js';
import { eligiblePublication, claimPublication } from 'lib/delivery.js';
import { publicationPrioritySql, discoveryPriorityJoin, salesOrderSql } from 'lib/publication-priority.js';
import { sendWhatsAppChannelText } from 'lib/whatsapp-channel.js';
import { cacheOfferImage } from 'lib/offer-images.js';
import { formatPromo } from 'lib/promo-message.js';
import { trackingUrl, applyTrackingToMessage } from 'lib/tracking-link.js';
import { loadPilotConfig } from 'lib/pilot.js';
import { filterByDestinationDayCap, pilotTurnLimit } from 'lib/pilot-core.js';
import { loadWhatsappChannelReady, loadWhatsappPilotContainment } from 'lib/whatsapp-containment.js';
import { settleDispatchRecheck } from 'lib/offer-expiry.js';
import { loadPolicyCounts, policyDayStartSql, policyTurnSlots, recordPolicyDecision } from 'lib/policy-gate.js';
import { isMediaError, planMediaFailure, validateOfferMedia, validateTextFallbackFields } from 'lib/media-policy.js';

export const access = 'scheduler';
export const methods = ['POST'];
const clean = (value, max = 300) => String(value ?? '').trim().slice(0, max);

export default async function(req, res) {
  // Alinhamento GROUP × CHANNEL (Frente A): este entregador só atende
  // CHANNEL e só roda com o flag do canal ligado (produtor usa a mesma
  // regra); GROUP é entregue pela ponte n8n. Sem flag, nada é claimado.
  // Modo piloto limita o turno; dry-run é prévia sem claim/envio.
  const pilot = await loadPilotConfig();
  // Hoje: canal fechado (flag/API/cron) e contenção piloto fechada por
  // padrão. Abrir exige decisão de Emerson nas duas frentes + destino na
  // lista explícita; fila preexistente fora da lista não é claimável.
  const [channel, containment] = await Promise.all([
    loadWhatsappChannelReady(), loadWhatsappPilotContainment(),
  ]);
  const channelEnabled = channel.channelEnabled && channel.channelApiConfigured;
  const dryRun = req.body?.dryRun === true || pilot.mode === 'dry-run';
  const pilotState = { open: containment.pilotOpen, allowedDestinations: containment.pilotDestinationIds.length };
  if (!dryRun && (!channelEnabled || !containment.pilotOpen || !containment.pilotDestinationIds.length)) {
    return res.json({ processed: 0, published: 0, failed: 0, unconfirmed: 0, waitingConnection: 0, deferred: 0, cancelled: 0,
      channelEnabled, whatsappPilot: pilotState,
      reason: !channelEnabled ? 'CHANNEL_NOT_ENABLED' : (!containment.pilotOpen ? 'WHATSAPP_PILOT_NOT_OPEN' : 'WHATSAPP_PILOT_DESTINATION_NOT_ALLOWED') });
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
      c.name AS "category", d.raw_data AS "promoMetadata", g.id AS "groupId", g.external_id AS "groupExternalId"
    FROM publications p
    LEFT JOIN offers o ON o.id=p.offer_id AND o.account_id=p.account_id
    ${discoveryPriorityJoin('o','d')}
    LEFT JOIN categories c ON c.id=o.category_id AND c.account_id=o.account_id
    JOIN promo_groups g ON g.id=p.group_id AND g.account_id=p.account_id
    WHERE p.status IN ('READY','RETRY')
      AND (p.next_attempt_at IS NULL OR p.next_attempt_at<=now())
      AND g.status='ACTIVE' AND g.platform='WHATSAPP'
      AND g.whatsapp_destination_type='CHANNEL'
      AND g.id=ANY($1::text[])
      AND NULLIF(trim(g.external_id),'') IS NOT NULL
      AND ${eligiblePublication}
    ORDER BY ${salesOrderSql('d')} DESC,${publicationPrioritySql('p','o','d')} DESC,p.created_at,d.commission_rate DESC NULLS LAST,p.id
    LIMIT ${Math.min(200, turnLimit * 8)}
  `, [containment.pilotDestinationIds])).rows;
  // Teto piloto por destino/dia também no canal (mesma regra do Telegram).
  let candidates = rows;
  if (pilot.mode === 'pilot' && candidates.length) {
    const groupIds = [...new Set(candidates.map(row => row.groupId))];
    const delivered = (await db.query(`
      SELECT group_id,count(*)::int AS delivered FROM publications
      WHERE group_id=ANY($1::text[])
        AND (status='DISPATCHING' OR (status='PUBLISHED' AND published_at >= ${policyDayStartSql()}))
      GROUP BY group_id`, [groupIds])).rows;
    candidates = filterByDestinationDayCap(candidates,
      Object.fromEntries(delivered.map(row => [row.group_id, row.delivered])), pilot);
  }
  const countersBefore = { turnLimit, selected: rows.length, afterDayCap: candidates.length };
  if (dryRun) {
    return res.json({ dryRun: true, sideEffects: false, channelEnabled, whatsappPilot: pilotState,
      pilot: { mode: pilot.mode, maxPerTurn: pilot.maxPerTurn },
      wouldDeliverThisTurn: channelEnabled && containment.pilotOpen ? Math.min(candidates.length, turnLimit) : 0,
      countersBefore, processed: 0, published: 0, failed: 0, unconfirmed: 0, waitingConnection: 0, deferred: 0, cancelled: 0 });
  }
  let processed = 0, published = 0, failed = 0, unconfirmed = 0, waitingConnection = 0, deferred = 0, cancelled = 0, claimed = 0;
  // Backfill: janela 8x o turno; item barrado na rechecagem não consome
  // a vaga do piloto — o próximo candidato entra no mesmo turno.
  const policyCounts = await loadPolicyCounts(db, candidates[0]?.accountId || '');
  const effectiveTurnLimit = Math.min(turnLimit, policyTurnSlots({ pilot, counts: policyCounts }));
  for (const item of candidates) {
    if (processed >= effectiveTurnLimit) break;
    const claim = await claimPublication(db, item.id, item.accountId, null, { whatsappPilot: containment, policy: pilot });
    if (!claim) continue;
    claimed++;
    const recheck = await settleDispatchRecheck({
      publicationId: item.id, accountId: item.accountId, dispatchToken: claim.dispatchToken, item,
    });
    if (recheck.action !== 'send') {
      if (recheck.action === 'cancel') cancelled++; else deferred++;
      continue;
    }
    const mediaCheck = validateOfferMedia({ contentType: item.contentType, imageUrl: item.imageUrl || item.offerImageUrl, imageStorageKey: item.imageStorageKey });
    let mediaTextFallback = null;
    if (!mediaCheck.valid) {
      const fields = validateTextFallbackFields({ title:item.offerTitle, currentPrice:item.currentPrice, affiliateUrl:item.affiliateUrl, couponUrl:item.couponUrl });
      if (!fields.valid) {
      await db.query("UPDATE publications SET status='FAILED',error_message=$3,next_attempt_at=NULL WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$4",
        [item.id, item.accountId, 'MEDIA_TEXT_FALLBACK_INVALID: ' + mediaCheck.code + '/' + fields.code, claim.dispatchToken]);
        await recordPolicyDecision(db, item.accountId, { allowed:false, code:fields.code, entry:'whatsapp-channel', pilotMode:pilot.mode }, { offerId:item.offerId, groupId:item.groupId, publicationId:item.id });
        failed++;
        continue;
      }
      mediaTextFallback = mediaCheck.code;
      await recordPolicyDecision(db, item.accountId, { allowed:true, code:'MEDIA_TEXT_FALLBACK_' + mediaCheck.code, entry:'whatsapp-channel', pilotMode:pilot.mode }, { offerId:item.offerId, groupId:item.groupId, publicationId:item.id });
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
      if(!mediaTextFallback&&item.contentType!=='MESSAGE'&&(item.imageStorageKey||item.imageUrl||item.offerImageUrl)){
        try{
          imageUrl=String(await cacheOfferImage({...item,imageUrl:item.imageUrl||item.offerImageUrl},db)||'').trim();
          if(!imageUrl)throw Object.assign(new Error('Mídia indisponível para o canal.'),{code:'MEDIA_FETCH_FAILED'});
        }catch(mediaError){
          if(!isMediaError(mediaError))throw mediaError;
          const plan=planMediaFailure({error:mediaError,attempts:Number(item.attempts||0)+1});
          if(plan.status!=='TEXT_FALLBACK')throw mediaError;
          const fields=validateTextFallbackFields({title:item.offerTitle,currentPrice:item.currentPrice,affiliateUrl:item.affiliateUrl,couponUrl:item.couponUrl});
          if(!fields.valid)throw Object.assign(new Error('Fallback texto sem campos revalidados: '+fields.code),{code:fields.code});
          await recordPolicyDecision(db,item.accountId,{allowed:true,code:'MEDIA_TEXT_FALLBACK_'+plan.code,entry:'whatsapp-channel',pilotMode:pilot.mode},{offerId:item.offerId,groupId:item.groupId,publicationId:item.id});
          imageUrl='';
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
      if (isMediaError(error)) {
        const plan0 = planMediaFailure({ error, attempts: Number(item.attempts || 0) + 1 });
        const plan = plan0.status==='TEXT_FALLBACK' ? {...plan0,status:'FAILED',terminal:true,reason:'MEDIA_TEXT_FALLBACK_FAILED'} : plan0;
        await db.query("UPDATE publications SET status=$3,error_message=$4,next_attempt_at=CASE WHEN $5::int IS NULL THEN NULL ELSE now()+($5::text||' seconds')::interval END WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$6",
          [item.id, item.accountId, plan.status, plan.reason + ': ' + clean(error?.message || plan.code), plan.nextAttemptSeconds, claim.dispatchToken]);
        if (plan.terminal) await recordPolicyDecision(db, item.accountId, { allowed:false, code:plan.code, entry:'whatsapp-channel', pilotMode:pilot.mode }, { offerId:item.offerId, groupId:item.groupId, publicationId:item.id });
        failed++;
        continue;
      }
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
  return res.json({ processed, published, failed, unconfirmed, waitingConnection, deferred, cancelled,
    channelEnabled, whatsappPilot: pilotState,
    countersBefore, countersAfter: { claimed, deferred, cancelled, processed, published, failed, unconfirmed, waitingConnection } });
}