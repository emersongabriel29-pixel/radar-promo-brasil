import { db } from 'lib/radar-db.js';
import { evaluateWhatsappManualSend } from 'lib/whatsapp-destination-core.js';
import { loadWhatsappChannelReady, loadWhatsappPilotContainment, recordWhatsappRefusal } from 'lib/whatsapp-containment.js';
import { getOrCreateAccount as getAccount,starter } from 'lib/accounts.js';
import { moneyCents,timeValue,colorValue,booleanValue,httpsUrl,mediaUrl } from 'lib/validation.js';
import { fingerprint as makeFingerprint } from 'lib/automation.js';
import { classifyProduct } from 'lib/category-classifier.js';
import { formatPromo } from 'lib/promo-message.js';
import {findBestApplicableCoupon} from 'lib/coupon-rules.js';
import { hydrateImages } from 'lib/offer-images.js';
import {setScheduleStatus,validDay} from 'lib/recurrences.js';
import {canActivateMonitor} from 'lib/monitoring.js';
import { enqueueMatches } from 'lib/autopilot.js';
import { checkEnqueueCapacity } from 'lib/queue-health.js';
import { notExpired48hSql } from 'lib/offer-expiry-core.js';
import { requestSchedulerNow } from 'lib/scheduler-now.js';
import { evaluatePolicyGate, loadPolicyCounts, recordPolicyDecision } from 'lib/policy-gate.js';
import { loadPilotConfig } from 'lib/pilot.js';

export const access='member';
export const methods=['GET','POST','PUT','DELETE'];

const uid=()=>crypto.randomUUID(),txt=(v,n=500)=>String(v??'').trim().slice(0,n),cents=v=>moneyCents(v);
// WhatsApp GROUP × CHANNEL (Frente A): canal só é destino válido com flag
// ligado + API configurada (mesma regra do produtor/entregador); comunidade
// segue sem entregador. Só presença da chave é checada, nunca o valor.
async function whatsappChannelReady(){
  const channel=await loadWhatsappChannelReady();
  return channel.channelEnabled&&channel.channelApiConfigured;
}
async function whatsappDestinationBlock(platform,destinationType,accountId=null,externalId='',enforceGroup=false){
  if(platform!=='WHATSAPP')return null;
  if(destinationType==='GROUP'){
    if(!enforceGroup)return null;
    const usable=(await db.query("SELECT id FROM whatsapp_connections WHERE account_id=$1 AND status='ACTIVE' AND external_id<>'' AND group_messaging_supported AND verified_groups @> jsonb_build_array($2::text) AND last_verified_at>=now()-interval '24 hours' AND last_verified_at<=now() LIMIT 1",[accountId,String(externalId||'')])).rows[0];
    return usable?null:'Grupo WhatsApp sem conexão verificada nas últimas 24 horas: nada foi enfileirado.';
  }
  if(destinationType==='CHANNEL'&&await whatsappChannelReady())return null;
  return destinationType==='CHANNEL'
    ? 'Canal WhatsApp ainda não está habilitado: ligue radar_whatsapp_channel_enabled e configure a API do canal antes de usar este destino.'
    : 'Este conector ainda não tem suporte verificado para comunidades WhatsApp.';
}
const STORES=['AMAZON','SHOPEE','MERCADO_LIVRE','SHEIN','ALIEXPRESS','MAGALU','CASAS_BAHIA','HOTMART','KABUM','AMERICANAS','NATURA','AVON'];
const url=v=>Boolean(httpsUrl(v));
const cash=v=>(Number(v||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const percent=(c,o)=>o>c?Math.round((o-c)*100/o):0;
const score=(t,c,o)=>Math.max(35,Math.min(98,45+percent(c,o)+(/iphone|samsung|air fryer|fralda|notebook|tv|playstation|perfume/i.test(t)?18:8)));
const slugify=v=>txt(v,80).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'operacao';

async function belongs(table,id,accountId){return Boolean((await db.query('SELECT id FROM '+table+' WHERE id=$1 AND account_id=$2',[id,accountId])).rows.length)}
async function categoryOk(id,a){return !id||belongs('categories',id,a)}

async function all(a){
  await starter(a.id);
  // J6 (2026-12-27): filtro de leitura das 48h no catálogo/fila do painel
  // — oferta ativa >48h sem revalidação oficial some da leitura mesmo
  // antes do cron do minuto 23 arquivar; ARCHIVED/histórico e mensagem
  // manual continuam visíveis (nenhuma função removida).
  const q=await Promise.all([
    db.query('SELECT id,name,icon,color,keywords,created_at AS "createdAt" FROM categories WHERE account_id=$1 ORDER BY name LIMIT 500',[a.id]),
    db.query('SELECT id,name,platform,whatsapp_destination_type AS "destinationType",category_id AS "categoryId",invite_url AS "inviteUrl",members,status,external_id AS "externalId",capacity,joined_24h AS "joined24h",left_24h AS "left24h",marketplace_subids AS "marketplaceSubids",created_at AS "createdAt" FROM promo_groups WHERE account_id=$1 ORDER BY platform,name LIMIT 500',[a.id]),
    db.query(`SELECT id,title,source,original_price AS "originalPrice",current_price AS "currentPrice",category_id AS "categoryId",affiliate_url AS "affiliateUrl",image_url AS "imageUrl",image_storage_key AS "imageStorageKey",product_url AS "productUrl",coupon_url AS "couponUrl",coupon_code AS "couponCode",discount_percent AS "discountPercent",score,status,message,fingerprint,validation_status AS "validationStatus",imported_by AS "importedBy",storefront_visible AS "storefrontVisible",subcategory,classification_tags AS "classificationTags",classification_confidence AS "classificationConfidence",classification_status AS "classificationStatus",classification_reason AS "classificationReason",source_category AS "sourceCategory",detected_at AS "detectedAt",created_at AS "createdAt" FROM offers WHERE account_id=$1 AND NOT (status IN ('PENDING','READY','APPROVED','PUBLISHED','SCHEDULED') AND NOT ${notExpired48hSql('offers')}) ORDER BY created_at DESC LIMIT 250`,[a.id]),
    db.query(`SELECT id,offer_id AS "offerId",group_id AS "groupId",content_type AS "contentType",schedule_id AS "scheduleId",status,scheduled_at AS "scheduledAt",published_at AS "publishedAt",clicks,message,image_url AS "imageUrl",image_storage_key AS "imageStorageKey",mode,attempts,error_message AS "errorMessage",priority,mention_all AS "mentionAll",connection_id AS "connectionId",created_at AS "createdAt" FROM publications WHERE account_id=$1 AND NOT (status IN ('READY','RETRY','SCHEDULED','DISPATCHING') AND content_type='PROMOTION' AND offer_id IS NOT NULL AND EXISTS(SELECT 1 FROM offers stale_offer WHERE stale_offer.id=publications.offer_id AND stale_offer.account_id=publications.account_id AND NOT ${notExpired48hSql('stale_offer')})) ORDER BY priority DESC,created_at DESC LIMIT 250`,[a.id]),
    db.query('SELECT id,name,source_type AS "sourceType",source_url AS "sourceUrl",external_source_id AS \"externalSourceId\",source_authorized AS "sourceAuthorized",affiliate_url AS "affiliateUrl",last_error AS "lastError",category_id AS "categoryId",mode,status,captured_count AS "capturedCount",last_run_at AS "lastRunAt",created_at AS "createdAt" FROM monitors WHERE account_id=$1 AND status<>\'ARCHIVED\' ORDER BY created_at DESC LIMIT 200',[a.id]),
    db.query('SELECT id,name,category_id AS "categoryId",start_time AS "startTime",end_time AS "endTime",interval_minutes AS "intervalMinutes",priority_mode AS "priorityMode",mention_all AS "mentionAll",link_preview AS "linkPreview",status,created_at AS "createdAt" FROM queues WHERE account_id=$1 ORDER BY created_at DESC LIMIT 100',[a.id]),
    db.query("SELECT id,name,message,group_id AS \"groupId\",recurrence,send_time AS \"sendTime\",weekday,once_date AS \"onceDate\",next_run_at AS \"nextRunAt\",last_error AS \"lastError\",status,last_run_at AS \"lastRunAt\",created_at AS \"createdAt\" FROM schedules WHERE account_id=$1 AND status<>'ARCHIVED' ORDER BY created_at DESC LIMIT 200",[a.id]),
    db.query("SELECT group_id AS \"groupId\",count(*) FILTER(WHERE event_type='JOIN')::int AS joined,count(*) FILTER(WHERE event_type='LEAVE')::int AS left,count(DISTINCT phone_hash)::int AS unique_leads FROM lead_events WHERE account_id=$1 AND occurred_at>now()-interval '30 days' GROUP BY group_id",[a.id]),
    db.query('SELECT id,event_type AS "eventType",title,details,status,created_at AS "createdAt" FROM activity_log WHERE account_id=$1 ORDER BY created_at DESC LIMIT 20',[a.id]),
    db.query('SELECT name,status,details,last_checked_at AS "lastCheckedAt" FROM account_integration_health WHERE account_id=$1 ORDER BY name LIMIT 100',[a.id]),
    db.query('SELECT auto_approve AS "autoApprove",minimum_score AS "minimumScore",maximum_batch AS "maximumBatch",require_image AS "requireImage",require_affiliate_link AS "requireAffiliateLink",timezone FROM account_settings WHERE account_id=$1',[a.id])
  ]);
  const offers=await hydrateImages(q[2].rows),publications=await hydrateImages(q[3].rows);
  return {account:a,categories:q[0].rows,groups:q[1].rows,offers,publications,monitors:q[4].rows,queues:q[5].rows,schedules:q[6].rows,leadStats:q[7].rows,activity:q[8].rows,integrations:q[9].rows,automation:q[10].rows[0]||{}};
}

const allowed={offer:['APPROVED','REJECTED','SCHEDULED','PUBLISHED'],group:['ACTIVE','PAUSED'],publication:['READY','SCHEDULED','PUBLISHED','FAILED'],monitor:['ACTIVE','PAUSED'],queue:['ACTIVE','PAUSED'],schedule:['ACTIVE','PAUSED']};

export default async function(req,res){
  if(!req.member)return res.status(401).json({error:'Não autorizado.'});
  const correlationId=crypto.randomUUID();
  try{
    const a=await getAccount(req.member);
    if(req.method==='GET')return res.json(await all(a));
    const b=req.body||{},entity=txt(b.entity,30);
    if(req.method==='POST'&&entity==='category'){
      if(!txt(b.name,80)||b.color&&!colorValue(b.color))return res.status(400).json({error:'Informe o nome e uma cor hexadecimal válida.'});
      const keywords=[...new Set((Array.isArray(b.keywords)?b.keywords:String(b.keywords||'').split(',')).map(x=>txt(x,60).toLowerCase()).filter(Boolean))].slice(0,30);
      if(!keywords.length)return res.status(400).json({error:'Informe pelo menos uma palavra-chave para o Radar reconhecer os produtos desta categoria.'});
      const created=await db.query('INSERT INTO categories(id,account_id,name,icon,color,keywords) VALUES($1,$2,$3,$4,$5,$6::jsonb) RETURNING id',[uid(),a.id,txt(b.name,80),txt(b.icon,8)||'🏷️',txt(b.color,10)||'#ff6a2a',JSON.stringify(keywords)]);
      return res.json({ok:true,id:created.rows[0].id});
    }else if(req.method==='POST'&&entity==='group'){
      if(!txt(b.name,100))return res.status(400).json({error:'Informe o nome do destino.'});
      const categoryId=txt(b.categoryId,80)||null;if(!(await categoryOk(categoryId,a.id)))return res.status(400).json({error:'Categoria inválida.'});
      const invite=txt(b.inviteUrl,600);if(invite&&!url(invite))return res.status(400).json({error:'Use um link HTTPS válido.'});
      const platform=txt(b.platform,20)||'WHATSAPP';if(!['WHATSAPP','TELEGRAM'].includes(platform))return res.status(400).json({error:'Plataforma de destino inválida.'});
      const destinationType=platform==='WHATSAPP'?(txt(b.destinationType,20)||'GROUP'):'GROUP';
      if(!['GROUP','CHANNEL','COMMUNITY'].includes(destinationType))return res.status(400).json({error:'Tipo de destino inválido.'});
      const externalId=txt(b.externalId,200)||null;
      await db.query('INSERT INTO promo_groups(id,account_id,name,platform,whatsapp_destination_type,category_id,invite_url,members,capacity,external_id,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[uid(),a.id,txt(b.name,100),platform,destinationType,categoryId,invite,Math.max(0,Number(b.members)||0),Math.max(1,Number(b.capacity)||1024),externalId,'PAUSED']);
    }else if(req.method==='POST'&&entity==='offer'){
      const imageKey=txt(b.imageKey,400)||null;
      if(imageKey&&(!imageKey.startsWith('products/'+String(req.member.id)+'/')||!/^products\/[^/]+\/[a-f\d-]+\.(png|jpg|webp)$/.test(imageKey)))return res.status(400).json({error:'Imagem não pertence à sua conta.'});
      let categoryId=txt(b.categoryId,80)||null;if(!(await categoryOk(categoryId,a.id)))return res.status(400).json({error:'Categoria inválida.'});
      const title=txt(b.title,220),affiliate=txt(b.affiliateUrl,1200),image=txt(b.imageUrl,1200),product=txt(b.productUrl,1200),coupon=txt(b.couponUrl,1200),couponCode=txt(b.couponCode,100),current=cents(b.currentPrice),original=b.originalPrice?cents(b.originalPrice):null;
      if(!title||!Number.isFinite(current)||current<=0||original!==null&&(!Number.isFinite(original)||original<current)||!url(affiliate)||!mediaUrl(image)||product&&!url(product)||coupon&&!url(coupon))return res.status(400).json({error:'Informe produto, preços válidos, link HTTPS de afiliado e uma imagem válida.'});
      // Porta única (Criação rápida): mídia precisa ser imagem direta
      // válida ou chave da conta; sem fallback texto depois.
      const quickGate=evaluatePolicyGate({entry:'quick-create',media:{imageUrl:image,imageStorageKey:imageKey}});
      if(!quickGate.allowed){await recordPolicyDecision(db,a.id,quickGate,{});return res.status(quickGate.status).json({error:quickGate.message,code:quickGate.code});}
      const source=txt(b.source,50)||'Outro',fp=await makeFingerprint({title,source,productUrl:product||affiliate,affiliateUrl:affiliate});
      const applicableCoupon=!couponCode&&b.useBestCoupon?await findBestApplicableCoupon(db,a.id,source,current):null;
      const finalCouponCode=couponCode||applicableCoupon?.code||'';
      const finalCouponUrl=coupon||applicableCoupon?.url||'';
      const couponSavingsCents=applicableCoupon?.savingsCents||0;
      const classified=classifyProduct({title,description:b.description,sourceCategory:b.sourceCategory});
      if(!categoryId){
        const matched=(await db.query('SELECT id FROM categories WHERE account_id=$1 AND lower(name)=lower($2) LIMIT 1',[a.id,classified.category])).rows[0];
        const fallback=matched||(await db.query('SELECT id FROM categories WHERE account_id=$1 AND lower(name)=lower($2) LIMIT 1',[a.id,'Ofertas gerais'])).rows[0];
        categoryId=fallback?.id||null;
      }
      const categoryName=categoryId?(await db.query('SELECT name FROM categories WHERE id=$1 AND account_id=$2',[categoryId,a.id])).rows[0]?.name:'';
      const automatic=formatPromo({title,source,category:categoryName,currentPrice:current,originalPrice:original,affiliateUrl:affiliate,couponUrl:finalCouponUrl,couponCode:finalCouponCode,couponSavingsCents,template:txt(b.messageTemplate,30)}).message;
      const customMessage=txt(b.message,3000);
      const couponNote=applicableCoupon&&!customMessage.toLowerCase().includes(finalCouponCode.toLowerCase())?'\n\n🏷️ Use o cupom *'+finalCouponCode+'*'+(couponSavingsCents>0?'\n💰 *COM CUPOM: '+cash(current-couponSavingsCents)+'*':'')+(finalCouponUrl?'\n🎟️ '+finalCouponUrl:''):'';
      const created=await db.query("INSERT INTO offers(id,account_id,title,source,original_price,current_price,category_id,affiliate_url,image_url,product_url,coupon_url,coupon_code,discount_percent,score,status,message,fingerprint,validation_status,imported_by,storefront_visible) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'PENDING',$15,$16,'APPROVED','MANUAL',$17) ON CONFLICT DO NOTHING RETURNING id",[uid(),a.id,title,source,original,current,categoryId,affiliate,image,product||null,finalCouponUrl||null,finalCouponCode||null,percent(current,original),score(title,current,original),customMessage?customMessage+couponNote:automatic,fp,booleanValue(b.storefrontVisible)]);
      if(!created.rows.length)return res.status(409).json({error:'Esta oferta já está cadastrada.'});
      const classificationStatus=txt(b.categoryId,80)?'MANUAL':classified.needsReview?'REVIEW':'AUTO';
      await db.query('UPDATE offers SET subcategory=$1,classification_tags=$2::jsonb,classification_confidence=$3,classification_status=$4,classification_reason=$5,source_category=$6 WHERE id=$7 AND account_id=$8',[classified.subcategory,JSON.stringify(classified.tags),classified.confidence,classificationStatus,txt(b.categoryId,80)?'manual_override':classified.reason,txt(b.sourceCategory,200)||null,created.rows[0].id,a.id]);
      if(imageKey)await db.query('UPDATE offers SET image_storage_key=$1 WHERE id=$2 AND account_id=$3',[imageKey,created.rows[0].id,a.id]);
    }else if(req.method==='POST'&&entity==='publication'){
      const offerId=txt(b.offerId,80),groupId=txt(b.groupId,80),found=(await db.query('SELECT message,image_url,image_storage_key,status,category_id FROM offers WHERE id=$1 AND account_id=$2',[offerId,a.id])).rows[0],group=(await db.query('SELECT id,platform,external_id,status,category_id,whatsapp_destination_type AS "destinationType" FROM promo_groups WHERE id=$1 AND account_id=$2',[groupId,a.id])).rows[0];
      if(!found||!group)return res.status(400).json({error:'Oferta ou grupo não pertence à sua conta.'});
      if(found.category_id&&group.category_id&&found.category_id!==group.category_id)return res.status(409).json({error:'A categoria da oferta não corresponde à categoria deste grupo. Escolha um destino compatível ou um grupo geral.'});
      if(!['APPROVED','PUBLISHED'].includes(found.status))return res.status(412).json({error:'Aprove a oferta antes de preparar o envio.'});
      // Contenção piloto + confirmação do avulso antes de qualquer
      // enfileiramento; recusa registrada em activity_log.
      let whatsappContainment=null;
      if(group.platform==='WHATSAPP'){
        whatsappContainment=await loadWhatsappPilotContainment();
        const gate=evaluateWhatsappManualSend({platform:group.platform,destinationId:group.id,destinationType:group.destinationType,...whatsappContainment,confirmed:b.confirmWhatsappManual,connectionVerified24h:true,channelReady:true});
        if(!gate.allowed){await recordWhatsappRefusal(a.id,{code:gate.code,entry:'manual-publication',offerId,groupId,destinationType:group.destinationType});return res.status(gate.status).json({error:gate.message,code:gate.code});}
      }
      const verifiedPrice=(await db.query("SELECT ph.id FROM offer_price_history ph JOIN offers o ON o.id=ph.offer_id AND o.account_id=ph.account_id WHERE ph.account_id=$1 AND ph.offer_id=$2 AND ph.source_type='OFFICIAL_API' AND ph.verified_at>=now()-interval '24 hours' AND ph.verified_at<=now() AND ph.price=o.current_price AND ph.original_price IS NOT DISTINCT FROM o.original_price AND ph.verified_at=(SELECT MAX(ph2.verified_at) FROM offer_price_history ph2 WHERE ph2.account_id=ph.account_id AND ph2.offer_id=ph.offer_id AND ph2.source_type='OFFICIAL_API') LIMIT 1",[a.id,offerId])).rows[0];
      if(!verifiedPrice)return res.status(412).json({error:'Envio bloqueado: o preço atual e o preço original precisam ser confirmados pela API oficial nas últimas 24 horas e corresponder aos valores da oferta.'});
      if(b.scheduledAt&&!Number.isFinite(Date.parse(b.scheduledAt)))return res.status(400).json({error:'Data de agendamento inválida.'});
      // Conexão verificada ≤24h (GROUP) / canal pronto (CHANNEL): destino
      // válido é critério de abertura junto da lista e da flag.
      const whatsappBlock=await whatsappDestinationBlock(group.platform,group.destinationType,a.id,group.external_id,true);
      if(whatsappBlock){await recordWhatsappRefusal(a.id,{code:'WHATSAPP_DESTINATION_NOT_READY',entry:'manual-publication',offerId,groupId,destinationType:group.destinationType});return res.status(412).json({error:whatsappBlock,code:'WHATSAPP_DESTINATION_NOT_READY'});}
      if(group.status!=='ACTIVE'||!String(group.external_id||'').trim()){
        if(group.platform==='WHATSAPP')await recordWhatsappRefusal(a.id,{code:'WHATSAPP_DESTINATION_INACTIVE',entry:'manual-publication',offerId,groupId,destinationType:group.destinationType});
        return res.status(412).json({error:'Ative um destino com ID oficial antes de preparar o envio.'});
      }
      const contentType=txt(b.contentType,20)||'PROMOTION';
      if(!['PROMOTION','MESSAGE'].includes(contentType))return res.status(400).json({error:'Tipo de publicação inválido.'});
      if(contentType==='MESSAGE'&&group.platform!=='TELEGRAM')return res.status(412).json({error:'Mensagem sem imagem está disponível neste fluxo apenas para Telegram.'});
      // Freio da fila (2026-12-25): nem o enfileiramento manual passa da
      // profundidade configurada por destino/total (capacidade do entregador).
      // Porta única (manual avulso): mídia, teto 2/destino/dia do piloto
      // contando todos os caminhos e freio 56/672 numa decisão registrada.
      // Agendamento futuro não consome o teto de hoje (entrega é no dia).
      const pilot=await loadPilotConfig();
      const policyCounts=b.scheduledAt?null:await loadPolicyCounts(db,a.id,[groupId]);
      const capacity=await checkEnqueueCapacity(db,a.id,groupId,1);
      const manualGate=evaluatePolicyGate({entry:'manual',platform:group.platform,destinationId:groupId,destinationType:group.destinationType,pilot,whatsapp:whatsappContainment,counts:policyCounts,delivery:!b.scheduledAt,turnCapApplies:false,media:contentType==='MESSAGE'?null:{imageUrl:found.image_url,imageStorageKey:found.image_storage_key},contentType,queueDepth:{destination:capacity.destinationDepth,total:capacity.totalDepth},queueLimits:capacity.limits});
      if(!manualGate.allowed){await recordPolicyDecision(db,a.id,manualGate,{offerId,groupId});return res.status(manualGate.status).json({error:manualGate.message,code:manualGate.code});}
      if(!capacity.allowed){if(group.platform==='WHATSAPP')await recordWhatsappRefusal(a.id,{code:'QUEUE_FULL',entry:'manual-publication',offerId,groupId,destinationType:group.destinationType});return res.status(429).json({error:'Fila cheia neste destino ('+capacity.destinationDepth+'/'+capacity.limits.perDestination+', total '+capacity.totalDepth+'/'+capacity.limits.total+'). Aguarde a entrega drenar ou ajuste radar_queue_max_depth_per_destination.',queueBackpressure:capacity});}
      const publicationId=uid();
      const manualTx=await db.transaction([
        {sql:'SELECT id FROM accounts WHERE id=$1 FOR UPDATE',params:[a.id]},
        {sql:"INSERT INTO publications(id,account_id,offer_id,group_id,status,scheduled_at,message,image_url,mode,priority,mention_all,image_storage_key,content_type,idempotency_key) SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14 WHERE NOT EXISTS(SELECT 1 FROM publications p WHERE p.account_id=$2 AND p.offer_id=$3 AND p.group_id=$4 AND p.status IN ('READY','RETRY','SCHEDULED','DISPATCHING','WAITING_CONFIRMATION')) AND (SELECT count(*) FROM publications p WHERE p.account_id=$2 AND p.group_id=$4 AND p.status IN ('READY','RETRY','SCHEDULED','DISPATCHING'))<$15 AND (SELECT count(*) FROM publications p WHERE p.account_id=$2 AND p.status IN ('READY','RETRY','SCHEDULED','DISPATCHING'))<$16 ON CONFLICT DO NOTHING RETURNING id",params:[publicationId,a.id,offerId,groupId,b.scheduledAt?'SCHEDULED':'READY',b.scheduledAt||null,txt(b.message,3000)||found.message,contentType==='MESSAGE'?null:found.image_url,txt(b.mode,30)||'ON_DEMAND',b.priority==='FLASH'?100:0,b.mentionAll==='true',contentType==='MESSAGE'?null:found.image_storage_key,contentType,txt(b.idempotencyKey,120)?'manual:'+txt(b.idempotencyKey,120):'manual:'+offerId+':'+groupId+':'+(b.scheduledAt||'now'),capacity.limits.perDestination,capacity.limits.total]},
        // Registro do manual de WhatsApp (J5) na mesma transação: só grava
        // se a publicação realmente entrou na fila.
        ...(group.platform==='WHATSAPP'?[{sql:"INSERT INTO activity_log(account_id,event_type,title,details,status) SELECT $1,'WHATSAPP_MANUAL_ENQUEUE','Envio manual de WhatsApp enfileirado',$2,'SUCCESS' WHERE EXISTS(SELECT 1 FROM publications WHERE id=$3 AND account_id=$1)",params:[a.id,'offer='+offerId+' group='+groupId+' type='+group.destinationType+' mode='+(txt(b.mode,30)||'ON_DEMAND')+' scheduledAt='+(b.scheduledAt||'now'),publicationId]}]:[])
      ]);
      if(!(manualTx.results[1].rows||[]).length){if(group.platform==='WHATSAPP')await recordWhatsappRefusal(a.id,{code:'WHATSAPP_MANUAL_DUPLICATE_OR_FULL',entry:'manual-publication',offerId,groupId,destinationType:group.destinationType});return res.status(409).json({error:'Já existe publicação ativa desta oferta neste destino ou a fila encheu durante o preparo. Nada duplicado foi enfileirado.'});}
      // J7: scheduler.now manual registrado (quem/quando/tetos do piloto);
      // fura a janela de observação, nunca os tetos 2/turno e 2/destino/dia.
      if(group.platform==='TELEGRAM'&&!b.scheduledAt)await requestSchedulerNow({route:'/api/jobs/telegram',origin:'manual-publication',accountId:a.id,memberId:req.member.id,groupId,offerId});
    }else if(req.method==='POST'&&entity==='monitor'){
      if(b.affiliateUrl&&!httpsUrl(b.affiliateUrl))return res.status(400).json({error:'Link oficial de afiliado inválido.'});
      if(!txt(b.name,120)||!url(b.sourceUrl)||!['WHATSAPP_GROUP','TELEGRAM_CHANNEL','WEBSITE','MARKETPLACE','FEED'].includes(b.sourceType||'WHATSAPP_GROUP')||!['SMART','ALL','CLONE'].includes(b.mode||'SMART'))return res.status(400).json({error:'Informe nome, origem HTTPS e modo válidos.'});
      const categoryId=txt(b.categoryId,80)||null;if(!(await categoryOk(categoryId,a.id)))return res.status(400).json({error:'Categoria inválida.'});
      const createdMonitor=await db.query('INSERT INTO monitors(id,account_id,name,source_type,source_url,category_id,mode,status,source_authorized,affiliate_url) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id',[uid(),a.id,txt(b.name,120),txt(b.sourceType,40)||'WHATSAPP_GROUP',txt(b.sourceUrl,1000),categoryId,txt(b.mode,30)||'SMART','PAUSED',booleanValue(b.sourceAuthorized),httpsUrl(b.affiliateUrl)||'']);return res.json({ok:true,id:createdMonitor.rows[0].id,status:'PAUSED'});
    }else if(req.method==='POST'&&entity==='queue'){
      if(!txt(b.name,120)||!timeValue(b.startTime||'08:00')||!timeValue(b.endTime||'22:00')||!['NEWEST_FIRST','BEST_SCORE','BIGGEST_DISCOUNT','FIFO'].includes(b.priorityMode||'NEWEST_FIRST'))return res.status(400).json({error:'Informe nome, horários e prioridade válidos.'});
      const categoryId=txt(b.categoryId,80)||null;if(!(await categoryOk(categoryId,a.id)))return res.status(400).json({error:'Categoria inválida.'});
      await db.query('INSERT INTO queues(id,account_id,name,category_id,start_time,end_time,interval_minutes,priority_mode,mention_all,link_preview,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[uid(),a.id,txt(b.name,120),categoryId,txt(b.startTime,5)||'08:00',txt(b.endTime,5)||'22:00',Math.max(1,Math.min(30,Number(b.intervalMinutes)||10)),txt(b.priorityMode,30)||'NEWEST_FIRST',b.mentionAll==='true',b.linkPreview!=='false','ACTIVE']);
    }else if(req.method==='POST'&&entity==='schedule'){
      const recurrence=b.recurrence||'DAILY',weekday=Number(b.weekday??1),onceDate=txt(b.onceDate,10)||null;
      if(!txt(b.name,120)||!txt(b.message,2500)||!timeValue(b.sendTime||'09:00')||!['DAILY','WEEKLY','WEEKDAYS','ONCE'].includes(recurrence)||!Number.isInteger(weekday)||weekday<0||weekday>6||recurrence==='ONCE'&&!validDay(onceDate))return res.status(400).json({error:'Informe nome, mensagem, horário, dia e recorrência válidos.'});
      const groupId=txt(b.groupId,80)||null;if(!groupId||!(await belongs('promo_groups',groupId,a.id)))return res.status(400).json({error:'Grupo inválido.'});
      await db.query('INSERT INTO schedules(id,account_id,name,message,group_id,recurrence,send_time,status,weekday,once_date) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[uid(),a.id,txt(b.name,120),txt(b.message,2500),groupId,recurrence,txt(b.sendTime,5)||'09:00','PAUSED',weekday,onceDate]);
    }else if(req.method==='PUT'&&entity==='groupConfig'){
      const item=txt(b.id,100),categoryId=txt(b.categoryId,80)||null,platform=txt(b.platform,20)||'WHATSAPP',externalId=txt(b.externalId,200)||null,invite=txt(b.inviteUrl,600),destinationType=platform==='WHATSAPP'?(txt(b.destinationType,20)||'GROUP'):'GROUP';
      if(!(await categoryOk(categoryId,a.id)))return res.status(400).json({error:'Categoria inválida.'});
      if(!['WHATSAPP','TELEGRAM'].includes(platform))return res.status(400).json({error:'Plataforma de grupo inválida.'});
      if(!['GROUP','CHANNEL','COMMUNITY'].includes(destinationType))return res.status(400).json({error:'Tipo de destino inválido.'});
      if(invite&&!url(invite))return res.status(400).json({error:'Use um link HTTPS válido.'});
      const changed=await db.query("UPDATE promo_groups SET name=$1,platform=$2,whatsapp_destination_type=$3,category_id=$4,invite_url=$5,members=$6,capacity=$7,external_id=$8,status='PAUSED' WHERE id=$9 AND account_id=$10 RETURNING id",[txt(b.name,100),platform,destinationType,categoryId,invite,Math.max(0,Number(b.members)||0),Math.max(1,Number(b.capacity)||1024),externalId,item,a.id]);
      if(!changed.rows.length)return res.status(404).json({error:'Destino não encontrado.'});
    }else if(req.method==='PUT'){
      const item=txt(b.id,100),status=txt(b.status,20),table={offer:'offers',group:'promo_groups',publication:'publications',monitor:'monitors',queue:'queues',schedule:'schedules'}[entity];
      if(!table||!allowed[entity]?.includes(status))return res.status(400).json({error:'Status ou ação inválida.'});
      if(entity==='schedule'){const changed=await setScheduleStatus(a.id,item,status);return res.json({ok:true,...changed});}
      if(entity==='offer'&&['APPROVED','PUBLISHED','SCHEDULED'].includes(status)){
        // Regra das 48 horas: oferta expirada (ARCHIVED) volta por override
        // humano só com nova revalidação de preço oficial ≤48h (snapshot
        // diário não conta); automaticamente, volta com revalidação ≤24h
        // batendo com o preço, pelo ranking (lib/autopilot.js).
        const currentState=(await db.query('SELECT status FROM offers WHERE id=$1 AND account_id=$2',[item,a.id])).rows[0];
        if(!currentState)return res.status(404).json({error:'Oferta não encontrada.'});
        if(String(currentState.status||'').toUpperCase()==='ARCHIVED'){
          const fresh=(await db.query("SELECT ph.id FROM offer_price_history ph WHERE ph.account_id=$1 AND ph.offer_id=$2 AND ph.source_type='OFFICIAL_API' AND ph.verified_at>now()-interval '48 hours' LIMIT 1",[a.id,item])).rows[0];
          if(!fresh)return res.status(412).json({error:'Oferta expirada pela regra das 48 horas: revalide o preço na API oficial (nova coleta) antes de aprovar novamente.'});
        }
      }
      if(entity==='offer'&&status==='APPROVED'){
        const currentOffer=(await db.query('SELECT classification_status FROM offers WHERE id=$1 AND account_id=$2',[item,a.id])).rows[0];
        if(!currentOffer)return res.status(404).json({error:'Oferta não encontrada.'});
        const selectedCategory=txt(b.categoryId,80);
        // Modelo automático (2026-12-26): classificação REVIEW sem categoria
        // escolhida não bloqueia a aprovação (override humano); categoria
        // informada continua sendo aplicada como MANUAL abaixo.
        if(selectedCategory){
          if(!(await categoryOk(selectedCategory,a.id)))return res.status(400).json({error:'Categoria inválida.'});
          await db.query("UPDATE offers SET category_id=$1,classification_status='MANUAL',classification_confidence=1,classification_reason='manual_category_override',updated_at=now() WHERE id=$2 AND account_id=$3",[selectedCategory,item,a.id]);
        }
      }
      if(entity==='publication'){
        if(status==='PUBLISHED')return res.status(412).json({error:'A entrega precisa ser confirmada pelo conector oficial.'});
        const current=(await db.query('SELECT p.status,p.offer_id AS "offerId",p.group_id AS "groupId",p.content_type AS "contentType",p.image_url AS "imageUrl",p.image_storage_key AS "imageStorageKey",g.platform,g.external_id,g.status AS "groupStatus",g.whatsapp_destination_type AS "destinationType" FROM publications p JOIN promo_groups g ON g.id=p.group_id AND g.account_id=p.account_id WHERE p.id=$1 AND p.account_id=$2',[item,a.id])).rows[0];
        if(!current)return res.status(404).json({error:'Registro não encontrado.'});
        if(['PUBLISHED','DISPATCHING'].includes(current.status))return res.status(409).json({error:'Esta publicação já foi enviada ou está em envio.'});
        if(current.status==='WAITING_CONFIRMATION'&&!booleanValue(b.confirmedNotDelivered))return res.status(409).json({error:'Confirme no destino que não houve entrega antes de reenviar.'});
        // Porta única no reenfileiramento (PUT READY/SCHEDULED), qualquer
        // canal: mídia válida + teto destino/dia do piloto contando todos
        // os caminhos. Confirmação do avulso WhatsApp segue abaixo.
        if(['READY','SCHEDULED'].includes(status)){
          const putGate=evaluatePolicyGate({entry:'manual',platform:current.platform,destinationId:current.groupId,destinationType:current.destinationType,pilot:await loadPilotConfig(),whatsapp:current.platform==='WHATSAPP'?await loadWhatsappPilotContainment():null,counts:status==='READY'?await loadPolicyCounts(db,a.id,[current.groupId]):null,delivery:status==='READY',turnCapApplies:false,media:current.contentType==='MESSAGE'?null:{imageUrl:current.imageUrl,imageStorageKey:current.imageStorageKey},contentType:current.contentType});
          if(!putGate.allowed){await recordPolicyDecision(db,a.id,putGate,{offerId:current.offerId,groupId:current.groupId,publicationId:item});return res.status(putGate.status).json({error:putGate.message,code:putGate.code});}
        }
        // Bypass fechado: PUT READY/SCHEDULED em publicação WhatsApp é
        // reenfileiramento avulso — mesma contenção piloto, confirmação,
        // destino válido e registro das outras entradas.
        if(current.platform==='WHATSAPP'&&['READY','SCHEDULED'].includes(status)){
          const containment=await loadWhatsappPilotContainment();
          const gate=evaluateWhatsappManualSend({platform:current.platform,destinationId:current.groupId,destinationType:current.destinationType,...containment,confirmed:b.confirmWhatsappManual,connectionVerified24h:true,channelReady:true});
          if(!gate.allowed){await recordWhatsappRefusal(a.id,{code:gate.code,entry:'put-publication',offerId:current.offerId,groupId:current.groupId,destinationType:current.destinationType,publicationId:item});return res.status(gate.status).json({error:gate.message,code:gate.code});}
          const block=await whatsappDestinationBlock(current.platform,current.destinationType,a.id,current.external_id,true);
          if(block||current.groupStatus!=='ACTIVE'||!String(current.external_id||'').trim()){
            await recordWhatsappRefusal(a.id,{code:'WHATSAPP_DESTINATION_NOT_READY',entry:'put-publication',offerId:current.offerId,groupId:current.groupId,destinationType:current.destinationType,publicationId:item});
            return res.status(412).json({error:block||'Ative um destino com ID oficial antes de preparar o envio.',code:'WHATSAPP_DESTINATION_NOT_READY'});
          }
          const changed=await db.transaction([
            {sql:'SELECT id FROM accounts WHERE id=$1 FOR UPDATE',params:[a.id]},
            {sql:"UPDATE publications SET status=$1,next_attempt_at=NULL,error_message=NULL WHERE id=$2 AND account_id=$3 AND status NOT IN ('PUBLISHED','DISPATCHING') RETURNING id",params:[status,item,a.id]},
            {sql:"INSERT INTO activity_log(account_id,event_type,title,details,status) SELECT $1,'WHATSAPP_MANUAL_REQUEUE','Reenfileiramento manual de WhatsApp (PUT)',$2,'SUCCESS' WHERE EXISTS(SELECT 1 FROM publications WHERE id=$3 AND account_id=$1 AND status=$4)",params:[a.id,'offer='+(current.offerId||'')+' group='+current.groupId+' type='+current.destinationType+' status='+status,item,status]}
          ]);
          if(!(changed.results[1].rows||[]).length)return res.status(404).json({error:'Registro não encontrado.'});
          return res.json({ok:true});
        }
      }
      if(entity==='monitor'&&status==='ACTIVE')await canActivateMonitor(a.id,item);
      if(entity==='group'&&status==='ACTIVE'){
        const destination=(await db.query('SELECT platform,external_id,whatsapp_destination_type AS "destinationType" FROM promo_groups WHERE id=$1 AND account_id=$2',[item,a.id])).rows[0];
        if(!destination)return res.status(404).json({error:'Destino não encontrado.'});
        const whatsappBlock=await whatsappDestinationBlock(destination.platform,destination.destinationType);if(whatsappBlock)return res.status(412).json({error:whatsappBlock});
        if(!String(destination.external_id||'').trim())return res.status(412).json({error:'Informe o ID oficial antes de ativar este destino.'});
      }
      const changed=await db.query('UPDATE '+table+' SET status=$1 WHERE id=$2 AND account_id=$3 RETURNING id',[status,item,a.id]);
      if(!changed.rows.length)return res.status(404).json({error:'Registro não encontrado.'});
      if(entity==='offer'&&status==='APPROVED'){
        try {
          const autoPublication=await enqueueMatches(a.id,item);
          return res.json({ok:true,autoPublication});
        } catch(error) {
          console.error('approved offer auto-publication failed',correlationId,error.code||error.name||'ERROR');
          return res.json({ok:true,autoPublication:{triggered:false,reason:'A oferta foi aprovada, mas o envio automático não pôde ser enfileirado. Tente novamente pelo piloto automático.'}});
        }
      }
    }else if(req.method==='DELETE'){
      const table={category:'categories',group:'promo_groups',offer:'offers',publication:'publications',monitor:'monitors',queue:'queues',schedule:'schedules'}[txt(req.query.entity,30)];
      if(!table)return res.status(400).json({error:'Ação inválida.'});
      if(table==='schedules'){await setScheduleStatus(a.id,txt(req.query.id,100),'ARCHIVED');return res.json({ok:true});}
      if(table==='monitors'){const r=await db.query("UPDATE monitors SET status='ARCHIVED' WHERE id=$1 AND account_id=$2 RETURNING id",[txt(req.query.id,100),a.id]);return res.status(r.rows.length?200:404).json(r.rows.length?{ok:true}:{error:'Monitor não encontrado.'});}
      const removed=await db.query('DELETE FROM '+table+' WHERE id=$1 AND account_id=$2 RETURNING id',[txt(req.query.id,100),a.id]);
      if(!removed.rows.length)return res.status(404).json({error:'Registro não encontrado.'});
    }else return res.status(400).json({error:'Ação inválida.'});
    return res.json({ok:true});
  }catch(e){if(!e.status)console.error('api/data',correlationId,e);return res.status(e.status||500).json({error:e.status?e.message:'Não foi possível concluir a operação.',correlationId})}
}
