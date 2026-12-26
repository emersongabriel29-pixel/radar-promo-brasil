import { config } from 'hatchable';
import { db } from 'lib/radar-db.js';

// Limites gratuitos e retenção (frente B, 2026-12-26). Medição somente
// leitura: contagem de tabelas e bytes por tabela via information_schema +
// pg_total_relation_size (consulta única, sem catálogo pg_*). O teto de
// tabelas do plano gratuito (50, auditoria de 2026-12-26) já está estourado
// com 68 tabelas; o teto de storage do plano não é exposto pela plataforma,
// então ele é configurável (radar_db_storage_limit_mb, 0 = desconhecido) e
// o alerta dispara a 70%/85% quando conhecido. Nada aqui apaga dado:
// retenção é sempre preview/dry-run até decisão explícita de expurgo.
export const FREE_TABLE_LIMIT_DEFAULT=50;
export const QUOTA_WARN_RATIO=0.7;
export const QUOTA_CRITICAL_RATIO=0.85;

// Retenção mínima segura proposta para descoberta histórica: snapshots
// guardam 90 dias e sempre o mais recente por identidade; itens de
// descoberta guardam 90 dias desde a última vez vistos (recoletáveis);
// ofertas arquivadas/rejeitadas e publicações canceladas guardam 180 dias;
// webhook events guardam 90 dias. Só preview nesta etapa.
export const RETENTION_POLICY={
  discoverySnapshotsDays:90,discoveryItemsDays:90,
  archivedOffersDays:180,cancelledPublicationsDays:180,webhookEventsDays:90,
  mode:'PREVIEW_ONLY'
};

async function configNumber(name,fallback){
  try{
    const raw=await config.get(name);
    if(raw===null||raw===undefined||raw==='')return fallback;
    const value=Number(raw);
    if(!Number.isFinite(value)||value<0)return fallback;
    if(value===0&&fallback>0)return fallback;
    return value;
  }catch{return fallback;}
}

export function quotaStatus({tables,tableLimit,bytes,storageLimitBytes}){
  const alerts=[];
  const tableRatio=tableLimit>0?tables/tableLimit:null;
  const storageRatio=storageLimitBytes>0?bytes/storageLimitBytes:null;
  if(tableRatio!==null&&tableRatio>=1)alerts.push({code:'TABLE_LIMIT_EXCEEDED',tables,tableLimit});
  else if(tableRatio!==null&&tableRatio>=QUOTA_WARN_RATIO)alerts.push({code:'TABLE_LIMIT_NEAR',tables,tableLimit,ratio:tableRatio});
  if(storageRatio!==null&&storageRatio>=QUOTA_CRITICAL_RATIO)alerts.push({code:'STORAGE_CRITICAL',bytes,storageLimitBytes,ratio:storageRatio});
  else if(storageRatio!==null&&storageRatio>=QUOTA_WARN_RATIO)alerts.push({code:'STORAGE_NEAR_LIMIT',bytes,storageLimitBytes,ratio:storageRatio});
  const status=alerts.some(a=>a.code.endsWith('EXCEEDED')||a.code.endsWith('CRITICAL'))?'CRITICAL'
    :alerts.length?'WARNING':storageRatio===null?'UNKNOWN_STORAGE_LIMIT':'OK';
  return {status,alerts,tableRatio,storageRatio};
}

export async function getStorageQuota(connection=db){
  const rows=(await connection.query(
    "SELECT table_name, pg_total_relation_size(quote_ident(table_name))::bigint AS bytes FROM information_schema.tables WHERE table_schema=current_schema() AND table_type='BASE TABLE' AND table_name NOT LIKE '\\_\\_%' ORDER BY bytes DESC"
  )).rows;
  const tables=rows.length;
  const bytes=rows.reduce((sum,r)=>sum+Number(r.bytes),0);
  const tableLimit=await configNumber('radar_db_table_limit',FREE_TABLE_LIMIT_DEFAULT);
  const storageLimitMb=await configNumber('radar_db_storage_limit_mb',0);
  const storageLimitBytes=storageLimitMb>0?storageLimitMb*1024*1024:0;
  return {
    tables,tableLimit,bytes,megabytes:Math.round(bytes/104857.6)/10,
    storageLimitBytes:storageLimitBytes||null,
    largestTables:rows.slice(0,5).map(r=>({table:r.table_name,bytes:Number(r.bytes)})),
    ...quotaStatus({tables,tableLimit,bytes,storageLimitBytes}),
    measuredAt:new Date().toISOString()
  };
}

// Preview de retenção (dry-run): conta o que sairia em cada regra, sem
// DELETE. accountId opcional restringe à conta; sem ele, mede o projeto.
export async function retentionPreview({accountId=null,policy=RETENTION_POLICY,connection=db}={}){
  const scope=accountId?' AND account_id=$1':'';
  const params=accountId?[accountId]:[];
  const count=async sql=>Number((await connection.query(sql,params)).rows[0].n);
  const [snapshots,items,offers,publications,webhooks]=await Promise.all([
    count(`SELECT count(*)::bigint AS n FROM affiliate_discovery_snapshots s WHERE s.captured_at<now()-interval '${policy.discoverySnapshotsDays} days'${scope.replace('account_id','s.account_id')} AND EXISTS(SELECT 1 FROM affiliate_discovery_snapshots newer WHERE newer.account_id=s.account_id AND newer.marketplace=s.marketplace AND newer.kind=s.kind AND newer.external_id=s.external_id AND newer.captured_at>s.captured_at)`),
    count(`SELECT count(*)::bigint AS n FROM affiliate_discovery_items WHERE last_seen_at<now()-interval '${policy.discoveryItemsDays} days'${scope}`),
    count(`SELECT count(*)::bigint AS n FROM offers WHERE status IN ('ARCHIVED','REJECTED','DUPLICATE_MERGED') AND updated_at<now()-interval '${policy.archivedOffersDays} days'${scope}`),
    count(`SELECT count(*)::bigint AS n FROM publications WHERE status='CANCELLED' AND created_at<now()-interval '${policy.cancelledPublicationsDays} days'${scope}`),
    count(`SELECT count(*)::bigint AS n FROM webhook_events WHERE created_at<now()-interval '${policy.webhookEventsDays} days'${scope}`)
  ]);
  return {
    mode:'PREVIEW_ONLY',policy,accountId,
    candidates:{discoverySnapshots:snapshots,discoveryItems:items,archivedOffers:offers,cancelledPublications:publications,webhookEvents:webhooks},
    totalCandidates:snapshots+items+offers+publications+webhooks,
    note:'Nenhum dado foi apagado. Expurgo exige backup completo restaurável e decisão explícita, em lote limitado.'
  };
}
