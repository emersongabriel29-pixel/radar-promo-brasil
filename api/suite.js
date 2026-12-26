import { db } from 'lib/radar-db.js';
import { getOrCreateAccount as account } from 'lib/accounts.js';
import { bindCredential } from 'lib/credential-bindings.js';
import { colorValue,booleanValue,httpsUrl } from 'lib/validation.js';
import { configuredBotToken,inspectBot } from 'lib/telegram.js';
import { createWhatsappConnection,changeWhatsappConnection,editWhatsappConnection,archiveWhatsappConnection } from 'lib/whatsapp-rotation.js';

export const access='member';
export const methods=['GET','POST','PUT','DELETE'];
const id=()=>crypto.randomUUID();
const text=(v,n=500)=>String(v??'').trim().slice(0,n);
const slugify=v=>text(v,80).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'operacao';
const STORES=['AMAZON','SHOPEE','MERCADO_LIVRE','SHEIN','ALIEXPRESS','MAGALU','CASAS_BAHIA','HOTMART','KABUM','AMERICANAS','NATURA','AVON'];

async function snapshot(a){
  const q=await Promise.all([
    db.query('SELECT marketplace,affiliate_tag AS "affiliateTag",subid_template AS "subidTemplate",conversion_endpoint AS "conversionEndpoint",social_profile_url AS "socialProfileUrl",status FROM marketplace_rules WHERE account_id=$1 ORDER BY marketplace',[a.id]),
    db.query("SELECT id,name,phone_number AS \"phoneNumber\",provider,external_id AS \"externalId\",priority,status,last_seen_at AS \"lastSeenAt\",failure_count AS \"failureCount\",last_dispatched_at AS \"lastDispatchedAt\",last_dispatch_sequence AS \"lastDispatchSequence\",interval_seconds AS \"intervalSeconds\",last_verified_at AS \"lastVerifiedAt\",group_messaging_supported AS \"groupMessagingSupported\" FROM whatsapp_connections WHERE account_id=$1 AND status<>'ARCHIVED' ORDER BY last_dispatch_sequence,priority,created_at,id",[a.id]),
    db.query('SELECT * FROM storefront_settings WHERE account_id=$1',[a.id]),
    db.query('SELECT network,status,external_id AS "externalId" FROM social_connections WHERE account_id=$1 ORDER BY network',[a.id]),
    db.query('SELECT plan,status,current_period_end AS "currentPeriodEnd" FROM subscriptions WHERE account_id=$1 ORDER BY created_at DESC LIMIT 1',[a.id]),
    db.query("SELECT count(DISTINCT phone_hash)::int AS unique_leads,count(*) FILTER(WHERE event_type='JOIN')::int AS joins,count(*) FILTER(WHERE event_type='LEAVE')::int AS leaves FROM lead_events WHERE account_id=$1 AND occurred_at>now()-interval '30 days'",[a.id]),
    db.query('SELECT id,name,bot_id AS "botId",bot_username AS "botUsername",secret_slot AS "secretSlot",priority,status,last_seen_at AS "lastSeenAt",failure_count AS "failureCount" FROM telegram_connections WHERE account_id=$1 ORDER BY priority,name',[a.id]),
    db.query('SELECT whatsapp_rotation_enabled AS enabled,whatsapp_dispatch_sequence AS sequence FROM account_settings WHERE account_id=$1',[a.id])
  ]);
  return {account:{id:a.id,name:a.name,slug:a.slug,plan:a.plan,status:a.status,trialEndsAt:a.trial_ends_at},marketplaces:q[0].rows,connections:q[1].rows,storefront:q[2].rows[0]||{},social:q[3].rows,subscription:q[4].rows[0]||null,leads:q[5].rows[0],telegramConnections:q[6].rows,whatsappRotation:{maxConnections:5,...q[7].rows[0]}};
}

export default async function(req,res){
  if(!req.member)return res.status(401).json({error:'Entre para continuar.'});
  try{
    const a=await account(req.member),b=req.body||{};
    if(req.method==='GET')return res.json(await snapshot(a));
    if(req.method==='POST'&&b.entity==='connection'){
      await createWhatsappConnection(a.id,b);
    }else if(req.method==='PUT'&&b.entity==='connection'){
      if(b.action==='EDIT')await editWhatsappConnection(a.id,b);else await changeWhatsappConnection(a.id,b);
    }else if(req.method==='PUT'&&b.entity==='whatsappRotation'){
      await db.query('UPDATE account_settings SET whatsapp_rotation_enabled=$2,updated_at=now() WHERE account_id=$1',[a.id,booleanValue(b.enabled)]);
    }else if(req.method==='DELETE'&&req.query.entity==='connection'){
      await archiveWhatsappConnection(a.id,text(req.query.id,100));
    }else if(req.method==='POST'&&b.entity==='telegramConnection'){
      const slot=Math.max(1,Math.min(3,Number(b.secretSlot)||1));await bindCredential('TELEGRAM',slot,a.id);const token=await configuredBotToken(slot),bot=await inspectBot(token),priority=Math.max(1,Math.min(9999,Number(b.priority)||100));
      await db.query("INSERT INTO telegram_connections(id,account_id,name,bot_id,bot_username,secret_slot,priority,status,last_seen_at) VALUES($1,$2,$3,$4,$5,$6,$7,'ACTIVE',now()) ON CONFLICT(account_id,secret_slot) DO UPDATE SET name=EXCLUDED.name,bot_id=EXCLUDED.bot_id,bot_username=EXCLUDED.bot_username,priority=EXCLUDED.priority,status='ACTIVE',failure_count=0,last_seen_at=now(),updated_at=now()",[id(),a.id,text(b.name,100)||('@'+(bot.username||bot.id)),String(bot.id),text(bot.username,100),slot,priority]);
    }else if(req.method==='PUT'&&b.entity==='marketplace'){
      if(!STORES.includes(b.marketplace))return res.status(400).json({error:'Loja inválida.'});
      if(!['PENDING','ACTIVE','PAUSED'].includes(b.status||'PENDING')||b.conversionEndpoint&&!httpsUrl(b.conversionEndpoint))return res.status(400).json({error:'Informe status válido, identificação de afiliado e endpoint HTTPS quando utilizado.'});
      const socialProfileUrl=text(b.socialProfileUrl,500);
      if(b.marketplace==='MERCADO_LIVRE'&&socialProfileUrl){let profile;try{profile=new URL(socialProfileUrl)}catch{return res.status(400).json({error:'URL de perfil social inválida.'})}if(profile.protocol!=='https:'||profile.hostname!=='www.mercadolivre.com.br'||!/^\/social\/[A-Za-z0-9._-]+\/?$/.test(profile.pathname)||profile.search||profile.hash||profile.username||profile.password||profile.port)return res.status(400).json({error:'Informe somente o link HTTPS do seu perfil social do Mercado Livre (/social/...).'})}
      await db.query("UPDATE marketplace_rules SET affiliate_tag=$1,subid_template=CASE WHEN $5='MERCADO_LIVRE' THEN '' ELSE $2 END,conversion_endpoint=CASE WHEN $5='MERCADO_LIVRE' THEN '' ELSE $3 END,social_profile_url=CASE WHEN $5='MERCADO_LIVRE' THEN $6 ELSE social_profile_url END,status='PENDING',updated_at=now() WHERE account_id=$4 AND marketplace=$5",[text(b.affiliateTag,200),text(b.subidTemplate,200)||'{group}',text(b.conversionEndpoint,1000),a.id,b.marketplace,socialProfileUrl]);
    }else if(req.method==='PUT'&&b.entity==='storefront'){
      if(b.primaryColor&&!colorValue(b.primaryColor))return res.status(400).json({error:'Use uma cor hexadecimal válida.'});
      const collshpUrl=text(b.collshpUrl,500);
      if(collshpUrl){let u;try{u=new URL(collshpUrl)}catch{return res.status(400).json({error:'URL da vitrine Collshp inválida.'})}if(u.protocol!=='https:'||u.hostname!=='collshp.com'||u.username||u.password||u.port||u.search!=='?view=storefront'&&u.search!=='')return res.status(400).json({error:'Use uma URL HTTPS válida da collshp.com.'})}
      await db.query('UPDATE storefront_settings SET title=$1,description=$2,primary_color=$3,published=$4,collshp_url=$5,updated_at=now() WHERE account_id=$6',[text(b.title,120),text(b.description,500),text(b.primaryColor,10)||'#1769e0',booleanValue(b.published),collshpUrl,a.id]);
    }else if(req.method==='PUT'&&b.entity==='account'){
      await db.query('UPDATE accounts SET name=$1,updated_at=now() WHERE id=$2',[text(b.name,100),a.id]);
    }else if(req.method==='PUT'&&b.entity==='telegramConnection'){
      const status=text(b.status,20);if(!['ACTIVE','PAUSED'].includes(status))return res.status(400).json({error:'Status inválido.'});
      const changed=await db.query('UPDATE telegram_connections SET status=$1,updated_at=now() WHERE id=$2 AND account_id=$3 RETURNING id',[status,text(b.id,100),a.id]);
      if(!changed.rows.length)return res.status(404).json({error:'Conexão não encontrada.'});
    }else return res.status(400).json({error:'Ação inválida.'});
    return res.json({ok:true,...await snapshot(a)});
  }catch(e){const message=e?.message||'Falha na configuração.';return res.status(e.status||(message.includes('Configure o token')||e?.code==='CREDENTIAL_OWNERSHIP'?412:500)).json({error:e.status||e.code==='CREDENTIAL_OWNERSHIP'||message.includes('Configure o token')?message:'Não foi possível salvar a configuração.'})}
}
