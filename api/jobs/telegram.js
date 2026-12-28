import { deliveryBackoffSeconds } from 'lib/delivery-retry.js';
import { db } from 'lib/radar-db.js';
import { configuredBotToken, sendTelegramOffer } from 'lib/telegram.js';
import { cacheOfferImage } from 'lib/offer-images.js';
import { formatPromo } from 'lib/promo-message.js';
import { eligiblePublication, deferUnsentPublications } from 'lib/delivery.js';
import { publicationPrioritySql, salesOrderSql } from 'lib/publication-priority.js';
import { medicationProductSql } from 'lib/product-safety.js';
import { claimWindowSize } from 'lib/queue-core.js';
import { classifyTelegramDeliveryError, TELEGRAM_MAX_ATTEMPTS } from 'lib/telegram-core.js';
import { runQueueWatchdog } from 'lib/queue-health.js';
import { trackingUrl, applyTrackingToMessage, DEFAULT_ORIGIN } from 'lib/tracking-link.js';
import { loadPilotConfig } from 'lib/pilot.js';
import { loadDispatchRecheckConfig, settleDispatchRecheck } from 'lib/offer-expiry.js';
import { filterByDestinationDayCap, parsePilotConfig, pilotTurnLimit } from 'lib/pilot-core.js';
import { loadPolicyCounts, policyClaimGuardSql, policyDayStartSql, policyTurnSlots, recordPolicyDecision } from 'lib/policy-gate.js';
import { isMediaError, planMediaFailure, validateOfferMedia, validateTextFallbackFields } from 'lib/media-policy.js';

export const access = 'scheduler';
export const methods = ['POST'];

const clean = (value, max=500) => String(value ?? '').trim().slice(0,max);
const asArray = value => Array.isArray(value) ? value : [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function claimBatch(accountId, ids, pilot = null) {
  const tokenById = new Map();
  const delays = [700, 1500, 3000, 6000];
  for (let attempt=0;;attempt++) {
    try {
      const result = await db.transaction([
        { sql: 'SELECT id FROM accounts WHERE id=$1 FOR UPDATE', params: [accountId] },
        { sql: `
          UPDATE publications p
          SET status='DISPATCHING',attempts=p.attempts+1,last_attempt_at=now(),dispatch_token=gen_random_uuid()::text
          FROM promo_groups g
          WHERE p.id IN (SELECT id FROM publications WHERE id=ANY($1::text[]) AND account_id=$2 AND status IN ('READY','RETRY') FOR UPDATE SKIP LOCKED) AND p.account_id=$2
            AND p.status IN ('READY','RETRY')
            AND (p.next_attempt_at IS NULL OR p.next_attempt_at<=now())
            AND g.id=p.group_id AND g.account_id=p.account_id
            AND g.status='ACTIVE' AND g.platform='TELEGRAM'
            ${policyClaimGuardSql(pilot)}
            AND ${eligiblePublication}
            AND NOT EXISTS(SELECT 1 FROM publications busy WHERE busy.account_id=p.account_id AND busy.group_id=p.group_id AND busy.status='DISPATCHING')
          RETURNING p.id,p.dispatch_token AS "dispatchToken"
        `, params: [ids, accountId] }
      ]);
      for (const row of (result.results[1]?.rows || [])) tokenById.set(row.id,row.dispatchToken);
      return tokenById;
    } catch (error) {
      const limited = /rate limit exceeded for db\/transaction/i.test(String(error?.message || ''));
      if (!limited || attempt >= delays.length) { if (error && typeof error === 'object') error.schedulerStage='claimBatch'; throw error; }
      await wait(delays[attempt] + Math.floor(Math.random()*350));
    }
  }
}

async function processAccount(accountId, settings, {deadline=Date.now()+50000,pilot=parsePilotConfig(),dispatchRecheck={mode:'off'}}={}) {
  const result = { accountId, claimedTurn: true, source: null, processed: 0, published: 0, failed: 0, unconfirmed: 0, skipped: 0, deferred: 0, cancelled: 0, claimed: 0, legacyPromoted: 0 };
  const runQuery = async (stage, sql, params) => {
    try { return await db.query(sql, params); }
    catch (error) { if (error && typeof error === 'object') error.schedulerStage = stage; throw error; }
  };
  const config = settings.source_config && typeof settings.source_config === 'object' ? settings.source_config : {};
  // Promover legacy→master_v1 não pode furar aprovação (automática por
  // ranking ou override) nem preço oficial ≤24h (gates em lib/delivery.js, para
  // todas as políticas). Só promove publicação cuja oferta já está
  // APPROVED/PUBLISHED e nunca altera o status da oferta (antes marcava
  // PENDING/NEEDS_REVIEW/APPROVED como READY, apagando a aprovação).
  const legacyPromotion = await runQuery('promoteLegacyReady', `
    WITH candidates AS (
      SELECT p.id,p.offer_id
      FROM publications p
      JOIN offers o ON o.id=p.offer_id AND o.account_id=p.account_id
      JOIN promo_groups g ON g.id=p.group_id AND g.account_id=p.account_id AND g.status='ACTIVE' AND g.platform='TELEGRAM' AND NULLIF(trim(g.external_id),'') IS NOT NULL
      WHERE p.account_id=$1 AND p.status='READY'
        AND COALESCE(p.eligibility_policy_version,'legacy')='legacy'
        AND p.content_type='PROMOTION'
        AND p.attempts<5
        AND o.status IN ('APPROVED','PUBLISHED')
        AND COALESCE(o.validation_status,'')<>'REJECTED'
        AND NULLIF(trim(o.title),'') IS NOT NULL
        AND o.current_price>0
        AND NULLIF(trim(o.affiliate_url),'') LIKE 'https://%'
        AND NOT ${medicationProductSql('o')}
        AND (g.category_id IS NULL OR g.category_id='cat-gerais' OR o.category_id=g.category_id)
        AND EXISTS(SELECT 1 FROM telegram_connections tc WHERE tc.account_id=p.account_id AND tc.status='ACTIVE')
      ORDER BY p.priority DESC,p.created_at ASC
      LIMIT $2
      FOR UPDATE OF p SKIP LOCKED
    ), promoted AS (
      UPDATE publications p
      SET eligibility_policy_version='master_v1'
      FROM candidates c
      WHERE p.id=c.id
      RETURNING p.offer_id
    )
    SELECT (SELECT count(*)::int FROM promoted) AS promoted_publications
  `,[accountId,Math.max(1,Math.min(50,Number(settings.batch_size)||12))]);
  result.legacyPromoted = Number(legacyPromotion.rows[0]?.promoted_publications||0);
  const configuredOrder = asArray(settings.source_order).map(x=>clean(x,60).toUpperCase()).filter(Boolean);
  // Timeout da fila (2026-12-25): a consulta antiga ordenava a fila elegível
  // inteira com joins pesados (lateral de descoberta, anti-duplicidade
  // AliExpress com regexp por linha) e o DISTINCT de fontes varria tudo —
  // quanto maior o backlog, mais lenta a consulta que deveria drená-lo
  // (SQLSTATE 57014, estágio candidates). Agora: janela limitada ordenada
  // por prioridade/idade (índice parcial idx_publications_queue_claim),
  // elegibilidade Fase 1 só dentro da janela e detalhes pesados só para os
  // IDs já selecionados. Item fora da janela entra nos próximos turnos;
  // vencido sai pela expiração de 48h, sem despejo de preço velho.
  // Modo piloto seguro (Frente A): religar não dispara a rajada de ~14 —
  // o turno entrega no máximo o teto do piloto (padrão 2) e cada destino
  // no máximo o teto diário do piloto (padrão 2/dia, America/Sao_Paulo).
  // "live" (opt-in explícito) restaura o batch_size configurado.
  const batchLimit = Math.max(1,pilotTurnLimit(settings.batch_size,pilot));
  const pilotDailyCapSql = pilot.mode==='pilot'
    ? `AND (SELECT count(*) FROM publications pub WHERE pub.account_id=p.account_id AND pub.group_id=p.group_id AND (pub.status='DISPATCHING' OR (pub.status='PUBLISHED' AND pub.published_at >= ${policyDayStartSql()}))) < ${pilot.maxPerDestinationDay}`
    : '';
  const windowSize = claimWindowSize(batchLimit);
  const windowCte = `
    WITH window_rows AS (
      SELECT p.id,p.account_id,p.offer_id,p.group_id,p.content_type,p.schedule_id,
             p.eligibility_policy_version,p.priority,p.created_at,p.next_attempt_at
      FROM publications p
      JOIN promo_groups g0 ON g0.id=p.group_id AND g0.account_id=p.account_id
        AND g0.status='ACTIVE' AND g0.platform='TELEGRAM' AND NULLIF(trim(g0.external_id),'') IS NOT NULL
      WHERE p.account_id=$1 AND p.status IN ('READY','RETRY')
        AND (p.next_attempt_at IS NULL OR p.next_attempt_at<=now())
        ${pilotDailyCapSql}
      ORDER BY p.priority DESC,p.created_at ASC
      LIMIT $2
    )`;
  const availableRows = (await runQuery('availableRows', windowCte + `
    SELECT DISTINCT COALESCE(upper(o.source),CASE WHEN p.content_type='MESSAGE' THEN 'MANUAL' END) AS source
    FROM window_rows p
    LEFT JOIN offers o ON o.id=p.offer_id AND o.account_id=p.account_id
    JOIN promo_groups g ON g.id=p.group_id AND g.account_id=p.account_id
    WHERE g.status='ACTIVE' AND g.platform='TELEGRAM'
      AND NULLIF(trim(g.external_id),'') IS NOT NULL
      AND ${eligiblePublication}
        AND COALESCE(upper(o.source),CASE WHEN p.content_type='MESSAGE' THEN 'MANUAL' END) IS NOT NULL
  `,[accountId,windowSize])).rows;
  const available = new Set(availableRows.map(row=>clean(row.source,60).toUpperCase()).filter(Boolean));
  const discovered = [...available].filter(source=>!configuredOrder.includes(source)).sort();
  const order = [...configuredOrder,...discovered];
  if (discovered.length) {
    await runQuery('persistSourceOrder', 'UPDATE publication_scheduler_settings SET source_order=$2::jsonb,updated_at=now() WHERE account_id=$1',[accountId,JSON.stringify(order)]);
  }
  const last = clean(settings.last_source,60).toUpperCase();
  const start = last ? Math.max(0,order.indexOf(last)+1) % Math.max(1,order.length) : 0;
  let selected = null, selectedConfig = null, rows = [];
  for (let offset=0;offset<order.length;offset++) {
    const source = order[(start+offset)%order.length];
    const item = config[source] && typeof config[source] === 'object' ? config[source] : {};
    if (item.enabled === false || !available.has(source)) { result.skipped++; continue; }
    const sourceBatch = Math.max(1,Math.min(100,Math.floor(Number(item.batchSize)||Number(settings.batch_size)||20)));
    const limit = Math.min(Number(settings.batch_size)||20,sourceBatch,batchLimit);
    // Fase 1: só IDs elegíveis da fonte dentro da janela limitada.
    const candidateIds = (await runQuery('candidates', windowCte + `
      SELECT p.id
      FROM window_rows p
      LEFT JOIN offers o ON o.id=p.offer_id AND o.account_id=p.account_id
      JOIN promo_groups g ON g.id=p.group_id AND g.account_id=p.account_id
      WHERE g.status='ACTIVE' AND g.platform='TELEGRAM'
        AND NULLIF(trim(g.external_id),'') IS NOT NULL
        AND ${eligiblePublication} AND COALESCE(upper(o.source),CASE WHEN p.content_type='MESSAGE' THEN 'MANUAL' ELSE '' END)=$3
      ORDER BY p.priority DESC,p.created_at ASC
      LIMIT $4
    `,[accountId,windowSize,source,claimWindowSize(limit)])).rows.map(row=>row.id);
    if (!candidateIds.length) { result.skipped++; continue; }
    // Fase 2: detalhes (categoria, descoberta, anti-duplicidade AliExpress)
    // só para os IDs da janela, reranqueados pela prioridade completa.
    const candidates = (await runQuery('candidateDetails', `
      SELECT p.id,p.group_id AS "groupId",p.content_type AS "contentType",p.account_id AS "accountId",
        p.message,p.offer_id AS "offerId",COALESCE(p.image_url,o.image_url) AS "imageUrl",
        COALESCE(p.image_storage_key,o.image_storage_key) AS "imageStorageKey",p.attempts,
        o.title AS "offerTitle",o.source,o.current_price AS "currentPrice",o.original_price AS "originalPrice",
        o.affiliate_url AS "affiliateUrl",o.coupon_code AS "couponCode",o.coupon_url AS "couponUrl",
        c.name AS "category",g.external_id AS "groupExternalId",
        d.sales_count AS "shopeeSales",d.rating AS "shopeeRating",d.raw_data AS "promoMetadata",(d.raw_data->>'isOfficialShop'='true') AS "shopeeOfficialShop"
      FROM publications p
      LEFT JOIN offers o ON o.id=p.offer_id AND o.account_id=p.account_id
      LEFT JOIN categories c ON c.id=o.category_id AND c.account_id=o.account_id
      LEFT JOIN LATERAL (
        SELECT sales_count,rating,commission_rate,brand_name,raw_data FROM affiliate_discovery_items
        WHERE account_id=o.account_id AND kind='PRODUCT'
          AND offer_id=o.id
        ORDER BY last_seen_at DESC LIMIT 1
      ) d ON true
      JOIN promo_groups g ON g.id=p.group_id AND g.account_id=p.account_id
      WHERE p.id=ANY($1::text[]) AND p.account_id=$2 AND p.status IN ('READY','RETRY')
        AND (p.next_attempt_at IS NULL OR p.next_attempt_at<=now())
        AND g.status='ACTIVE' AND g.platform='TELEGRAM'
        AND NULLIF(trim(g.external_id),'') IS NOT NULL
        AND ${eligiblePublication}
        AND (upper(COALESCE(o.source,''))<>'ALIEXPRESS' OR NOT EXISTS (
          SELECT 1 FROM publications recent
          JOIN offers recent_offer ON recent_offer.id=recent.offer_id AND recent_offer.account_id=recent.account_id
          JOIN affiliate_discovery_items recent_item ON recent_item.offer_id=recent_offer.id AND recent_item.account_id=recent_offer.account_id AND recent_item.marketplace='ALIEXPRESS' AND recent_item.kind='PRODUCT'
          WHERE recent.account_id=p.account_id AND recent.group_id=p.group_id AND recent.status IN ('PUBLISHED','DISPATCHING')
            AND COALESCE(recent.published_at,recent.last_attempt_at,recent.created_at)>=now()-interval '24 hours'
            AND upper(recent_offer.source)='ALIEXPRESS'
            AND (
              recent_item.external_id=(SELECT current_item.external_id FROM affiliate_discovery_items current_item WHERE current_item.offer_id=o.id AND current_item.account_id=o.account_id AND current_item.marketplace='ALIEXPRESS' AND current_item.kind='PRODUCT' ORDER BY current_item.last_seen_at DESC LIMIT 1)
              OR lower(regexp_replace(COALESCE(recent_offer.title,''),'[^a-zA-Z0-9]+','','g'))=lower(regexp_replace(COALESCE(o.title,''),'[^a-zA-Z0-9]+','','g'))
            )
        ))
      ORDER BY ${salesOrderSql('d')} DESC,${publicationPrioritySql('p','o','d')} DESC,p.created_at ASC,d.commission_rate DESC NULLS LAST,p.id ASC
      LIMIT $3
    `,[candidateIds,accountId,Math.min(200,limit*8)])).rows;
    if (candidates.length) { selected=source; selectedConfig=item; rows=candidates; break; }
    result.skipped++;
  }

  if (!selected || !rows.length) {
    await runQuery('markIdle', "UPDATE publication_scheduler_settings SET last_result=$2::jsonb,updated_at=now() WHERE account_id=$1",[accountId,JSON.stringify({status:'IDLE',reason:'NO_ELIGIBLE_PUBLICATIONS',skipped:result.skipped})]);
    return result;
  }

  result.source = selected;
  const connections = (await runQuery('loadConnections', "SELECT id,secret_slot AS \"secretSlot\" FROM telegram_connections WHERE account_id=$1 AND status='ACTIVE' ORDER BY failure_count,priority,last_seen_at DESC NULLS LAST",[accountId])).rows;
  if (!connections.length) {
    await runQuery('markBlocked', "UPDATE publication_scheduler_settings SET last_source=$2,last_result=$3::jsonb,updated_at=now() WHERE account_id=$1",[accountId,selected,JSON.stringify({status:'BLOCKED',reason:'NO_ACTIVE_TELEGRAM_BOT',source:selected})]);
    return result;
  }

  // Teto diário do piloto também dentro do turno: duas entregas ao mesmo
  // destino não furam o cap quando ele já entregou cap-1 hoje.
  if (pilot.mode==='pilot' && rows.length) {
    const groupIds=[...new Set(rows.map(row=>row.groupId))];
    const delivered=(await runQuery('pilotDeliveredToday',`
      SELECT group_id,count(*)::int AS delivered FROM publications
      WHERE account_id=$1 AND group_id=ANY($2::text[])
        AND (status='DISPATCHING' OR (status='PUBLISHED' AND published_at >= ${policyDayStartSql()}))
      GROUP BY group_id`,[accountId,groupIds])).rows;
    const before=rows.length;
    rows=filterByDestinationDayCap(rows,Object.fromEntries(delivered.map(row=>[row.group_id,row.delivered])),pilot);
    result.skipped+=before-rows.length;
    if(!rows.length){
      await runQuery('markPilotCapped',"UPDATE publication_scheduler_settings SET last_source=$2,last_result=$3::jsonb,updated_at=now() WHERE account_id=$1",[accountId,selected,JSON.stringify({status:'PILOT_CAPPED',reason:'DESTINATION_DAY_CAP',source:selected})]);
      return result;
    }
  }
  const tokens = new Map();
  for (const connection of connections) {
    try { tokens.set(connection.id,await configuredBotToken(connection.secretSlot,accountId)); }
    catch (error) { console.error('telegram bot token unavailable',connection.id,String(error?.message||'TOKEN_ERROR').slice(0,100)); }
  }
  // Backfill do turno piloto: pool maior que o teto, claim em ondas.
  // Item barrado na rechecagem (defer/cancel) não consome a vaga — o
  // próximo candidato é claimado no mesmo turno. Contadores antes/depois
  // registrados no resultado e em last_result.
  result.countersBefore = { turnLimit: batchLimit, selected: rows.length };
  result.processed = 0;
  let pool = [...rows];
  while (pool.length && result.processed < batchLimit) {
    const policyCounts = await loadPolicyCounts(db, accountId);
    const slots = Math.min(batchLimit - result.processed,
      policyTurnSlots({ pilot, counts: policyCounts, turnUsed: result.processed }));
    if (slots <= 0) { result.skipped += pool.length; break; }
    const waveCandidates = pool.splice(0, slots);
    const claimed = await claimBatch(accountId, waveCandidates.map(row => row.id), pilot);
    const wave = waveCandidates.filter(item => claimed.has(item.id))
      .map(item => ({ ...item, dispatchToken: claimed.get(item.id) }));
    if (!wave.length) continue;
    result.claimed += wave.length;
    for (const [itemIndex, item] of wave.entries()) {
      if (Date.now() + 20000 >= deadline) {
        result.deferred += await deferUnsentPublications(db, accountId, wave.slice(itemIndex));
        pool = [];
        break;
      }
      // Rechecagem DISPATCHING em block: com caminho RETRY, sem caminho
      // CANCELLED terminal (sem zumbi), nunca entrega velho.
      const recheck = await settleDispatchRecheck({
        publicationId: item.id, accountId, dispatchToken: item.dispatchToken, item,
      });
      if (recheck.action !== 'send') {
        console.warn('[dispatch-recheck] ' + recheck.action + ' stale dispatch (block)', JSON.stringify({
          accountId, publicationId: item.id, offerId: item.offerId, reason: recheck.reason,
        }));
        if (recheck.action === 'cancel') result.cancelled++; else result.deferred++;
        continue;
      }
      const mediaCheck = validateOfferMedia({ contentType: item.contentType, imageUrl: item.imageUrl, imageStorageKey: item.imageStorageKey });
      let mediaTextFallback = null;
      if (!mediaCheck.valid) {
        const fields = validateTextFallbackFields({ title:item.offerTitle, currentPrice:item.currentPrice, affiliateUrl:item.affiliateUrl, couponUrl:item.couponUrl });
        if (!fields.valid) {
        await runQuery('markMediaInvalidTerminal', "UPDATE publications SET status='FAILED',error_message=$3,next_attempt_at=NULL,telegram_connection_id=NULL,dispatch_token=NULL WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$4",[item.id,accountId,'MEDIA_TEXT_FALLBACK_INVALID: '+mediaCheck.code+'/'+fields.code,item.dispatchToken]);
          await recordPolicyDecision(db, accountId, { allowed:false, code:fields.code, entry:'scheduler', pilotMode:pilot.mode }, { offerId:item.offerId, groupId:item.groupId, publicationId:item.id });
          result.failed++;
          continue;
        }
        mediaTextFallback = mediaCheck.code;
        await recordPolicyDecision(db, accountId, { allowed:true, code:'MEDIA_TEXT_FALLBACK_'+mediaCheck.code, entry:'scheduler', pilotMode:pilot.mode }, { offerId:item.offerId, groupId:item.groupId, publicationId:item.id });
      }
      result.processed++;
    let sent=false,lastError='Nenhum bot ativo conectado.',lastFailure=null;
    for (const connection of connections) {
      const token=tokens.get(connection.id);
      if (!token) continue;
      let providerAccepted=false;
      try {
        const affiliate=String(item.affiliateUrl||'').trim();
        // Atribuição: enviar o link rastreável /api/r/<publicação> (registra
        // clique por grupo/oferta e redireciona ao afiliado), nunca o direto.
        const tracked=trackingUrl(DEFAULT_ORIGIN,item.id)||affiliate;
        const baseMessage=applyTrackingToMessage(String(item.message||''),affiliate,tracked);
        const couponUrl=String(item.couponUrl||'').trim();
        let message=item.contentType==='MESSAGE'
          ? (item.couponCode&&couponUrl&&!baseMessage.includes(couponUrl)?baseMessage+String.fromCharCode(10,10)+'🎟️ Resgate o cupom aqui: '+couponUrl:baseMessage)
          : formatPromo({title:item.offerTitle,source:item.source,category:item.category,currentPrice:Number(item.currentPrice)||0,originalPrice:Number(item.originalPrice)||0,affiliateUrl:tracked,couponCode:item.couponCode,couponUrl,promoMetadata:item.promoMetadata}).message;
        if(item.contentType!=='MESSAGE'&&String(item.source||'').toUpperCase()==='SHOPEE'){
          const signals=[];
          if(item.shopeeSales!==null&&item.shopeeSales!==undefined&&Number.isFinite(Number(item.shopeeSales)))signals.push('🔥 '+Number(item.shopeeSales).toLocaleString('pt-BR')+' vendidos');
          if(item.shopeeRating!==null&&item.shopeeRating!==undefined&&Number.isFinite(Number(item.shopeeRating))&&Number(item.shopeeRating)>0)signals.push('⭐ '+Number(item.shopeeRating).toFixed(1).replace('.',',')+'/5');
          if(item.shopeeOfficialShop===true)signals.unshift('🏬 Loja oficial');
          if(signals.length)message=message.replace(/\n\nℹ️/, '\n\n'+signals.join('  |  ')+'\n\nℹ️');
        }
        const hasImage=!mediaTextFallback&&Boolean(item.imageStorageKey||item.imageUrl);
        let imageUrl=null;
        let external;
        try{
          if(item.contentType!=='MESSAGE'&&hasImage) imageUrl=await cacheOfferImage({...item,imageUrl:item.imageUrl},db);
          external=await sendTelegramOffer(token,{...item,imageUrl,message,affiliateUrl:tracked});
        }catch(mediaError){
          if(!isMediaError(mediaError))throw mediaError;
          const plan=planMediaFailure({error:mediaError,attempts:Number(item.attempts||0)+1});
          if(plan.status!=='TEXT_FALLBACK')throw mediaError;
          const fields=validateTextFallbackFields({title:item.offerTitle,currentPrice:item.currentPrice,affiliateUrl:item.affiliateUrl,couponUrl:item.couponUrl});
          if(!fields.valid)throw Object.assign(new Error('Fallback texto sem campos revalidados: '+fields.code),{code:fields.code});
          await recordPolicyDecision(db,accountId,{allowed:true,code:'MEDIA_TEXT_FALLBACK_'+plan.code,entry:'scheduler',pilotMode:pilot.mode},{offerId:item.offerId,groupId:item.groupId,publicationId:item.id});
          external=await sendTelegramOffer(token,{...item,imageUrl:null,message,affiliateUrl:tracked});
        }
        providerAccepted=true;
        await runQuery('markPublished', "UPDATE publications SET status='PUBLISHED',published_at=now(),error_message=NULL,telegram_connection_id=$3,external_message_id=$4,dispatch_token=NULL WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$5",[item.id,accountId,connection.id,String(external?.message_id||''),item.dispatchToken]);
        await runQuery('markConnectionHealthy', "UPDATE telegram_connections SET failure_count=0,last_seen_at=now(),status='ACTIVE',updated_at=now() WHERE id=$1 AND account_id=$2",[connection.id,accountId]);
        result.published++;sent=true;break;
      } catch(error) {
        lastFailure=error;
        lastError=String(error?.message||error).slice(0,500);
        if(providerAccepted||error?.code==='DELIVERY_UNCONFIRMED'||/timeout|timed out|ECONNRESET|socket hang up/i.test(lastError)){
          await runQuery('markWaitingConfirmation', "UPDATE publications SET status='WAITING_CONFIRMATION',error_message='Entrega incerta. Confira o destino antes de reenviar.',dispatch_token=NULL WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$3",[item.id,accountId,item.dispatchToken]);
          result.unconfirmed++;sent=true;break;
        }
        if(isMediaError(error)){
          const plan=planMediaFailure({error,attempts:Number(item.attempts||0)+1});
          if(plan.status==='TEXT_FALLBACK'||plan.terminal){
            await runQuery('markMediaFailedTerminal', "UPDATE publications SET status='FAILED',error_message=$3,next_attempt_at=NULL,telegram_connection_id=NULL,dispatch_token=NULL WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$4",[item.id,accountId,plan.reason+': '+lastError,item.dispatchToken]);
            await recordPolicyDecision(db, accountId, { allowed:false, code:plan.code, entry:'scheduler', pilotMode:pilot.mode }, { offerId:item.offerId, groupId:item.groupId, publicationId:item.id });
          }else{
            await runQuery('markMediaRetry', "UPDATE publications SET status='RETRY',error_message=$3,next_attempt_at=now()+($5::text||' seconds')::interval,telegram_connection_id=NULL,dispatch_token=NULL WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$4",[item.id,accountId,plan.reason+': '+lastError,item.dispatchToken,plan.nextAttemptSeconds]);
          }
          result.failed++;sent=true;break;
        }
        // Fase E: erro permanente de destino não degrada o bot nem
        // recircula: FAILED com motivo de roteamento, sem failure_count.
        const permanent=classifyTelegramDeliveryError(error);
        if(permanent.permanentDestination){
          await runQuery('markDestinationFailed', "UPDATE publications SET status='FAILED',error_message=$3,telegram_connection_id=NULL,dispatch_token=NULL WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$4",[item.id,accountId,permanent.reason+': '+lastError,item.dispatchToken]);
          result.failed++;sent=true;break;
        }
        await runQuery('markConnectionFailure', "UPDATE telegram_connections SET failure_count=failure_count+1,status=CASE WHEN failure_count+1>=3 THEN 'DEGRADED' ELSE status END,updated_at=now() WHERE id=$1 AND account_id=$2",[connection.id,accountId]);
      }
    }
    if(!sent){
      // Fase E: teto de tentativas — attempts já inclui o claim atual
      // (item.attempts é o valor pré-claim). Esgotou: FAILED (DLQ lógica),
      // sem recircular para sempre.
      if(Number(item.attempts||0)+1>=TELEGRAM_MAX_ATTEMPTS){
        await runQuery('markAttemptsExhausted', "UPDATE publications SET status='FAILED',error_message=$3,telegram_connection_id=NULL,dispatch_token=NULL WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$4",[item.id,accountId,'MAX_ATTEMPTS_EXHAUSTED: '+lastError,item.dispatchToken]);
      }else{
        const retrySeconds=deliveryBackoffSeconds(item.attempts,lastFailure?.retryAfterSeconds);
        await runQuery('markRetryOrFailed', "UPDATE publications SET status='RETRY',error_message=$3,next_attempt_at=now()+($4::text||' seconds')::interval,telegram_connection_id=NULL,dispatch_token=NULL WHERE id=$1 AND account_id=$2 AND status='DISPATCHING' AND dispatch_token=$5",[item.id,accountId,lastError,retrySeconds,item.dispatchToken]);
      }
      result.failed++;
    }
    // Telegram groups are rate-limited to roughly 20 messages/minute; keep a 3.1s gap per message.
    // No piloto, o espaçamento mínimo configurado (padrão 10s) vale entre mensagens do turno.
    const spacingMs=pilot.mode==='pilot'?pilot.messageSpacingSeconds*1000:3100;
    if ((itemIndex<wave.length-1||pool.length)&&result.processed<batchLimit&&Date.now()+20000+spacingMs<deadline) await wait(spacingMs);
    }
  }
  result.countersAfter = { claimed: result.claimed, deferred: result.deferred, cancelled: result.cancelled,
    processed: result.processed, published: result.published, failed: result.failed, unconfirmed: result.unconfirmed };

  const interval = selectedConfig?.intervalMinutes == null ? Number(settings.interval_minutes)||10 : Math.max(1,Math.min(1440,Number(selectedConfig.intervalMinutes)||Number(settings.interval_minutes)||10));
  await runQuery('markTurnComplete', `
    UPDATE publication_scheduler_settings
    SET last_source=$2,
        next_turn_at=CASE WHEN $3::integer=60 THEN date_trunc('hour',COALESCE(last_run_at,now()))+interval '1 hour' ELSE COALESCE(last_run_at,now())+($3::text||' minutes')::interval END,
        last_result=$4::jsonb,updated_at=now()
    WHERE account_id=$1
  `,[accountId,selected,interval,JSON.stringify({status:'PROCESSED',source:selected,processed:result.processed,published:result.published,failed:result.failed,unconfirmed:result.unconfirmed,deferred:result.deferred,cancelled:result.cancelled,countersBefore:result.countersBefore,countersAfter:result.countersAfter,intervalMinutes:interval})]);
  return result;
}

export default async function handler(req,res) {
  const totals={accounts:0,turns:0,processed:0,published:0,failed:0,unconfirmed:0,skipped:0,legacyPromoted:0,deferred:0,cancelled:0,results:[]};
  const deadline=Date.now()+50000;
  try {
    // Dry-run real (Frente A): testar a fila sem publicar. Nenhuma escrita,
    // nenhum claim, nenhum envio — só a prévia do que o turno entregaria.
    const pilot=await loadPilotConfig();
    const dispatchRecheck=await loadDispatchRecheckConfig();
    totals.dispatchRecheck=dispatchRecheck;
    totals.pilot={mode:pilot.mode,maxPerTurn:pilot.maxPerTurn,maxPerDestinationDay:pilot.maxPerDestinationDay,minArmDelayMinutes:pilot.minArmDelayMinutes,messageSpacingSeconds:pilot.messageSpacingSeconds};
    if (req.body?.dryRun===true || pilot.mode==='dry-run') {
      const preview=(await db.query(`
        SELECT count(*)::int AS total
        FROM publications p
        JOIN promo_groups g ON g.id=p.group_id AND g.account_id=p.account_id
        WHERE p.status IN ('READY','RETRY')
          AND (p.next_attempt_at IS NULL OR p.next_attempt_at<=now())
          AND g.status='ACTIVE' AND g.platform='TELEGRAM'
          AND NULLIF(trim(g.external_id),'') IS NOT NULL
          AND ${eligiblePublication}
      `)).rows[0];
      const queuedAvailable=Number(preview?.total||0);
      return res.json({ok:true,dryRun:true,sideEffects:false,pilot:totals.pilot,queuedAvailable,
        wouldDeliverThisTurn:Math.min(queuedAvailable,pilot.maxPerTurn),published:0});
    }
    await db.query(`
      INSERT INTO publication_scheduler_settings(account_id)
      SELECT DISTINCT g.account_id
      FROM promo_groups g JOIN accounts a ON a.id=g.account_id AND a.status='ACTIVE'
      WHERE g.status='ACTIVE' AND g.platform='TELEGRAM' AND NULLIF(trim(g.external_id),'') IS NOT NULL
      ON CONFLICT(account_id) DO NOTHING
    `);
    await db.query("UPDATE publications SET status='WAITING_CONFIRMATION',error_message='Envio interrompido. Confira o destino antes de reenviar.',dispatch_token=NULL WHERE status='DISPATCHING' AND last_attempt_at<now()-interval '20 minutes' AND group_id IN (SELECT id FROM promo_groups WHERE platform='TELEGRAM')");
    const due=(await db.query("SELECT account_id FROM publication_scheduler_settings WHERE enabled=true AND next_turn_at<=now() ORDER BY next_turn_at LIMIT 25")).rows;
    for(const row of due){
      if(Date.now()+20000>=deadline)break;
      const claimed=(await db.query(`
        UPDATE publication_scheduler_settings
        SET next_turn_at=now()+(interval_minutes::text||' minutes')::interval,last_run_at=now(),updated_at=now()
        WHERE account_id=$1 AND enabled=true AND next_turn_at<=now()
        RETURNING account_id,interval_minutes,batch_size,source_order,source_config,last_source
      `,[row.account_id])).rows[0];
      if(!claimed)continue;
      totals.turns++;
      try{
        const result=await processAccount(row.account_id,claimed,{deadline,pilot,dispatchRecheck});
        totals.accounts++;totals.processed+=result.processed;totals.published+=result.published;totals.failed+=result.failed;totals.unconfirmed+=result.unconfirmed;totals.skipped+=result.skipped;totals.legacyPromoted+=result.legacyPromoted;totals.deferred+=result.deferred||0;totals.cancelled+=result.cancelled||0;
        totals.results.push(result);
      }catch(error){
        totals.failed++;
        const errorStage=String(error?.schedulerStage||'processAccount').slice(0,60);
        const errorCode=String(error?.code||error?.name||'ERROR').slice(0,80);
        const errorDetail=String(error?.message||'').replace(/Bearer\s+\S+/gi,'Bearer [redacted]').replace(/(token|secret|api[_-]?key)=?[^&\s]+/gi,'$1=[redacted]').slice(0,160);
        console.error('publication scheduler account failed',row.account_id,errorStage,errorCode,errorDetail);
        await db.query("UPDATE publication_scheduler_settings SET last_result=$2::jsonb,updated_at=now() WHERE account_id=$1",[row.account_id,JSON.stringify({status:'ERROR',stage:errorStage,error:errorCode,detail:errorDetail})]);
      }
    }
    // Watchdog da fila: elegível parado sem entrega confirmada vira alerta
    // em log (e no readiness); sem envio externo. Falha do watchdog não
    // derruba o turno de entrega.
    let queueWatchdog=null;
    try { queueWatchdog=await runQueueWatchdog(db,totals.results.map(r=>r.accountId)); }
    catch(error){ console.error('queue watchdog failed',String(error?.code||error?.name||'ERROR').slice(0,60)); }
    return res.json({ok:totals.failed===0,...totals,queueWatchdog,centralScheduler:true,cadence:'hourly-cron'});
  }catch(error){
    console.error('publication scheduler failed',String(error?.code||error?.name||'ERROR').slice(0,80),String(error?.message||'').slice(0,180));
    return res.status(500).json({error:'Falha no escalonador central de publicações.'});
  }
}