import { db } from 'lib/radar-db.js';
import { requestSchedulerNow } from 'lib/scheduler-now.js';
import { getOrCreateAccount } from 'lib/accounts.js';
import { httpsUrl } from 'lib/validation.js';
import { checkEnqueueCapacity } from 'lib/queue-health.js';
import { evaluatePolicyGate, loadPolicyCounts, policyDestinationDaySlots, recordPolicyDecision } from 'lib/policy-gate.js';
import { loadPilotConfig } from 'lib/pilot.js';
import { validateOfferMedia } from 'lib/media-policy.js';
// Offer eligibility is checked from account-scoped rows below.

export const access='member';
export const methods=['GET','POST'];
const clean=(v,n=120)=>String(v??'').trim().slice(0,n);
const id=()=>crypto.randomUUID();

async function owner(req){return getOrCreateAccount(req.member)}
async function loadPreview(accountId,categoryId,groupId){
  const groups=(await db.query("SELECT id,name,platform,category_id AS \"categoryId\",external_id AS \"externalId\",status FROM promo_groups WHERE account_id=$1 AND platform='TELEGRAM' ORDER BY name",[accountId])).rows;
  const botConnected=Boolean((await db.query("SELECT id FROM telegram_connections WHERE account_id=$1 AND status='ACTIVE' LIMIT 1",[accountId])).rows[0]);
  const chosen=groupId?groups.filter(g=>g.id===groupId):groups.filter(g=>g.status==='ACTIVE'&&String(g.externalId||'').trim());
  if(groupId&&!chosen.length)throw Object.assign(new Error('Destino Telegram não encontrado nesta conta.'),{status:400});
  const offers=(await db.query("SELECT id,title,source,category_id AS \"categoryId\",current_price AS \"currentPrice\",original_price AS \"originalPrice\",affiliate_url AS \"affiliateUrl\",image_url AS \"imageUrl\",image_storage_key AS \"imageStorageKey\",message,status,storefront_visible AS \"storefrontVisible\" FROM offers o WHERE account_id=$1 AND status IN ('APPROVED','PUBLISHED') AND image_url IS NOT NULL AND affiliate_url LIKE 'https://%' AND current_price>0 AND original_price>current_price AND EXISTS(SELECT 1 FROM offer_price_history ph WHERE ph.account_id=o.account_id AND ph.offer_id=o.id AND ph.source_type='OFFICIAL_API' AND ph.verified_at>=now()-interval '24 hours' AND ph.verified_at<=now() AND ph.original_price IS NOT NULL AND ph.price=o.current_price AND ph.original_price=o.original_price AND ph.verified_at=(SELECT MAX(ph2.verified_at) FROM offer_price_history ph2 WHERE ph2.account_id=o.account_id AND ph2.offer_id=o.id AND ph2.source_type='OFFICIAL_API')) AND ($2::text IS NULL OR category_id=$2) ORDER BY created_at DESC LIMIT 100",[accountId,categoryId||null])).rows;
  // Porta única: mídia inválida barra a oferta do lote (sem fallback texto).
  const validOffers=offers.filter(o=>httpsUrl(o.affiliateUrl)&&validateOfferMedia({imageUrl:o.imageUrl,imageStorageKey:o.imageStorageKey}).valid);
  const eligible=validOffers;
  const routes=chosen.map(g=>{
    const matching=eligible.filter(o=>!g.categoryId||g.categoryId===o.categoryId);
    return {groupId:g.id,groupName:g.name,platform:g.platform,categoryId:g.categoryId,externalId:g.externalId,status:g.status,botConnected,ready:Boolean(botConnected&&g.status==='ACTIVE'&&String(g.externalId||'').trim()),offers:matching.map(o=>({id:o.id,title:o.title,source:o.source,categoryId:o.categoryId,currentPrice:o.currentPrice,storefrontVisible:o.storefrontVisible})),count:matching.length};
  });
  return {routes,eligibleCount:eligible.length,offerCount:offers.length,botConnected,groupsConfigured:chosen.filter(g=>g.status==='ACTIVE'&&String(g.externalId||'').trim()).length};
}

export default async function(req,res){
 try{
  if(!req.member)return res.status(401).json({error:'Não autorizado.'});
  const account=await owner(req);
  if(req.method==='GET'){
    const rows=(await db.query("SELECT batch_id AS \"batchId\",batch_category_id AS \"categoryId\",group_id AS \"groupId\",status,count(*)::int AS count,min(created_at) AS \"createdAt\",max(published_at) AS \"publishedAt\" FROM publications WHERE account_id=$1 AND batch_id IS NOT NULL GROUP BY batch_id,batch_category_id,group_id,status ORDER BY min(created_at) DESC LIMIT 100",[account.id])).rows;
    return res.json({batches:rows});
  }
  const body=req.body||{},action=clean(body.action,20).toUpperCase(),categoryId=clean(body.categoryId,100)||null,groupId=clean(body.groupId,100)||null;
  if(!['PREVIEW','SEND'].includes(action))return res.status(400).json({error:'Ação inválida.'});
  const preview=await loadPreview(account.id,categoryId,groupId);
  if(action==='PREVIEW')return res.json({ok:true,...preview,note:'Prévia somente leitura; nenhum envio foi feito.'});
  const group=preview.routes.find(g=>g.groupId===groupId);
  if(!group||!group.ready)return res.status(412).json({error:'Ative um destino Telegram e informe o ID oficial antes de enviar.'});
  if(!group.count)return res.status(412).json({error:'Não há ofertas elegíveis: é necessário preço original maior que o atual, confirmação recente pela API oficial, imagem e link HTTPS válido.'});
  if(body.confirmSend!==true)return res.status(400).json({error:'Confirmação explícita necessária para publicar ofertas reais.'});
  const batchId=id();
  const candidates=group.offers;
  const existing=(await db.query("SELECT offer_id AS \"offerId\" FROM publications WHERE account_id=$1 AND group_id=$2 AND status IN ('READY','RETRY','SCHEDULED','DISPATCHING','PUBLISHED') AND offer_id IS NOT NULL",[account.id,groupId])).rows;
  const already=new Set(existing.map(x=>x.offerId));
  const eligibleOffers=candidates.filter(o=>!already.has(o.id));
  if(!eligibleOffers.length)return res.status(409).json({error:'Todas as ofertas deste lote já têm publicação existente neste destino.'});
  // Freio da fila (2026-12-25): lote só enfileira até a profundidade
  // configurada do destino/total; o excedente é reportado, não despejado.
  const capacity=await checkEnqueueCapacity(db,account.id,groupId,1);
  if(!capacity.allowed)return res.status(429).json({error:'Fila cheia neste destino ('+capacity.destinationDepth+'/'+capacity.limits.perDestination+', total '+capacity.totalDepth+'/'+capacity.limits.total+'). Aguarde a entrega drenar.',queueBackpressure:capacity});
  // Porta única (lote): teto 2/destino/dia do piloto contando todos os
  // caminhos limita o lote de hoje; excedente é reportado, não despejado.
  const pilot=await loadPilotConfig();
  const policyCounts=await loadPolicyCounts(db,account.id,[groupId]);
  const batchGate=evaluatePolicyGate({entry:'batch',platform:'TELEGRAM',destinationId:groupId,pilot,counts:policyCounts,delivery:true,turnCapApplies:false,queueDepth:{destination:capacity.destinationDepth,total:capacity.totalDepth},queueLimits:capacity.limits});
  if(!batchGate.allowed){await recordPolicyDecision(db,account.id,batchGate,{groupId});return res.status(batchGate.status).json({error:batchGate.message,code:batchGate.code});}
  const daySlots=policyDestinationDaySlots({pilot,counts:policyCounts,destinationId:groupId});
  const offers=eligibleOffers.slice(0,Math.min(capacity.headroom,daySlots));
  const blockedByCapacity=eligibleOffers.length-offers.length;
  if(blockedByCapacity)console.warn('[queue-backpressure] batch blocked by capacity',JSON.stringify({accountId:account.id,groupId,blockedByCapacity,limits:capacity.limits}));
  await db.transaction([{sql:'SELECT id FROM accounts WHERE id=$1 FOR UPDATE',params:[account.id]},...offers.map(o=>({sql:"INSERT INTO publications(id,account_id,offer_id,group_id,status,scheduled_at,message,image_url,image_storage_key,mode,priority,batch_id,batch_category_id,idempotency_key) SELECT $1,$2,o.id,$4,'READY',NULL,o.message,o.image_url,o.image_storage_key,'BATCH',0,$5,$6,$7 FROM offers o WHERE o.id=$3 AND o.account_id=$2 AND o.status IN ('APPROVED','PUBLISHED') AND o.affiliate_url LIKE 'https://%' AND o.image_url IS NOT NULL AND NOT EXISTS(SELECT 1 FROM publications p WHERE p.account_id=$2 AND p.offer_id=o.id AND p.group_id=$4 AND p.status IN ('READY','RETRY','SCHEDULED','DISPATCHING','WAITING_CONFIRMATION','PUBLISHED')) AND (SELECT count(*) FROM publications p WHERE p.account_id=$2 AND p.group_id=$4 AND p.status IN ('READY','RETRY','SCHEDULED','DISPATCHING'))<$8 AND (SELECT count(*) FROM publications p WHERE p.account_id=$2 AND p.status IN ('READY','RETRY','SCHEDULED','DISPATCHING'))<$9 ON CONFLICT DO NOTHING RETURNING id",params:[id(),account.id,o.id,groupId,batchId,categoryId||o.categoryId||null,'batch:'+o.id+':'+groupId,capacity.limits.perDestination,capacity.limits.total]}))]);
  // J7: scheduler.now manual registrado (quem/quando/tetos do piloto);
  // fura a janela de observação, nunca os tetos 2/turno e 2/destino/dia.
  await requestSchedulerNow({route:'/api/jobs/telegram',origin:'batch-send',accountId:account.id,memberId:req.member.id,groupId,batchId});
  const result=(await db.query("SELECT status,count(*)::int AS count FROM publications WHERE account_id=$1 AND batch_id=$2 GROUP BY status",[account.id,batchId])).rows;
  const prepared=result.reduce((sum,row)=>sum+Number(row.count||0),0);
  return res.json({ok:true,batchId,prepared,blockedByCapacity:blockedByCapacity+(offers.length-prepared),queueBackpressure:capacity,results:result,message:'Lote enviado ao agendador. Confira o status por publicação antes de reenviar.'});
 }catch(e){return res.status(e.status||500).json({error:e.status?e.message:'Falha ao processar lote.'})}
}