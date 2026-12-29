import { config } from 'hatchable';
import { db, getDbProvider } from 'lib/radar-db.js';

// Limites gratuitos e retenção (frente B, 2026-12-26). Medição somente
// leitura: contagem de tabelas e bytes por tabela via information_schema +
// pg_total_relation_size (consulta única, sem catálogo pg_*). Nada aqui
// apaga dado: retenção é sempre preview/dry-run até decisão explícita de
// expurgo.
//
// Rótulo por provedor (correção 2026-12-29, Frente 2 aprovada por Emerson):
// a medição roda no banco vivo roteado por lib/radar-db.js, então o teto
// comparado tem que ser o do provedor medido. O teto de 50 tabelas é do
// Hatchable Free (auditoria de 2026-12-26) e só se aplica com
// provider=HATCHABLE. Com provider=SUPABASE (banco vivo desde o corte de
// 2026-12-26) não há esse teto de tabelas: compara-se bytes contra o teto
// conhecido do Supabase Free, 500 MB de banco
// (lib/documentation/BANCO-SUPABASE-CORTE-2026-12-26.md). Convenção de MB
// já existente neste código: 1 MB = 1024*1024 bytes, logo o teto é
// 500*1024*1024 = 524.288.000 bytes. Antes desta correção o readiness
// media o Supabase (68 tabelas, ~368 MiB) e comparava com o limite de
// tabelas do Hatchable, gerando CRITICAL falso (TABLE_LIMIT_EXCEEDED).
// radar_db_storage_limit_mb configurado (>0) continua tendo prioridade
// nos dois provedores; sem configuração, Hatchable segue sem teto de
// bytes conhecido (UNKNOWN_STORAGE_LIMIT) e Supabase usa os 500 MB.
export const FREE_TABLE_LIMIT_DEFAULT=50;
export const SUPABASE_FREE_STORAGE_LIMIT_MB=500;
export const QUOTA_WARN_RATIO=0.7;
export const QUOTA_CRITICAL_RATIO=0.85;

// Retenção de descoberta 48h (regra permanente de Emerson, 2026-12-26):
// snapshots e itens sem oferta vinculada com mais de 48h saem
// automaticamente (lib/discovery-retention.js, cron horário). Este preview
// mede os candidatos da mesma regra; ofertas/publicações não entram.
export const RETENTION_POLICY={
  discoverySnapshotsHours:48,discoveryItemsHours:48,
  archivedOffersDays:180,cancelledPublicationsDays:180,webhookEventsDays:60,
  mode:'ACTIVE_48H'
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

// provider ausente = HATCHABLE (comportamento histórico/testes locais).
// Com provider=SUPABASE o limite de tabelas é ignorado mesmo se vier
// preenchido: ele pertence a outro provedor e não pode gerar alerta.
export function quotaStatus({provider='HATCHABLE',tables,tableLimit,bytes,storageLimitBytes}){
  const alerts=[];
  const effectiveTableLimit=provider==='SUPABASE'?null:tableLimit;
  const tableRatio=effectiveTableLimit>0?tables/effectiveTableLimit:null;
  const storageRatio=storageLimitBytes>0?bytes/storageLimitBytes:null;
  if(tableRatio!==null&&tableRatio>=1)alerts.push({code:'TABLE_LIMIT_EXCEEDED',tables,tableLimit:effectiveTableLimit});
  else if(tableRatio!==null&&tableRatio>=QUOTA_WARN_RATIO)alerts.push({code:'TABLE_LIMIT_NEAR',tables,tableLimit:effectiveTableLimit,ratio:tableRatio});
  if(storageRatio!==null&&storageRatio>=QUOTA_CRITICAL_RATIO)alerts.push({code:'STORAGE_CRITICAL',bytes,storageLimitBytes,ratio:storageRatio});
  else if(storageRatio!==null&&storageRatio>=QUOTA_WARN_RATIO)alerts.push({code:'STORAGE_NEAR_LIMIT',bytes,storageLimitBytes,ratio:storageRatio});
  const status=alerts.some(a=>a.code.endsWith('EXCEEDED')||a.code.endsWith('CRITICAL'))?'CRITICAL'
    :alerts.length?'WARNING':storageRatio===null?'UNKNOWN_STORAGE_LIMIT':'OK';
  return {status,alerts,tableRatio,storageRatio,
    storagePercent:storageRatio===null?null:Math.round(storageRatio*1000)/10};
}

// providerOverride só para teste; em produção o provedor é o roteado por
// lib/radar-db.js (mesma decisão que escolhe onde a query acima roda).
export async function getStorageQuota(connection=db,providerOverride=null){
  const rows=(await connection.query(
    "SELECT table_name, pg_total_relation_size(quote_ident(table_name))::bigint AS bytes FROM information_schema.tables WHERE table_schema=current_schema() AND table_type='BASE TABLE' AND table_name NOT LIKE '\\_\\_%' ORDER BY bytes DESC"
  )).rows;
  const tables=rows.length;
  const bytes=rows.reduce((sum,r)=>sum+Number(r.bytes),0);
  const provider=(providerOverride||await getDbProvider())==='SUPABASE'?'SUPABASE':'HATCHABLE';
  const configuredStorageLimitMb=await configNumber('radar_db_storage_limit_mb',0);
  const storageLimitMb=configuredStorageLimitMb>0?configuredStorageLimitMb
    :provider==='SUPABASE'?SUPABASE_FREE_STORAGE_LIMIT_MB:0;
  const storageLimitBytes=storageLimitMb>0?storageLimitMb*1024*1024:0;
  const tableLimit=provider==='SUPABASE'?null
    :await configNumber('radar_db_table_limit',FREE_TABLE_LIMIT_DEFAULT);
  return {
    provider,tables,tableLimit,bytes,megabytes:Math.round(bytes/104857.6)/10,
    storageLimitMb:storageLimitMb||null,
    storageLimitBytes:storageLimitBytes||null,
    largestTables:rows.slice(0,5).map(r=>({table:r.table_name,bytes:Number(r.bytes)})),
    ...quotaStatus({provider,tables,tableLimit,bytes,storageLimitBytes}),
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
    count(`SELECT count(*)::bigint AS n FROM affiliate_discovery_snapshots s WHERE s.captured_at<now()-interval '${policy.discoverySnapshotsHours} hours'${scope.replace('account_id','s.account_id')}`),
    count(`SELECT count(*)::bigint AS n FROM affiliate_discovery_items WHERE last_seen_at<now()-interval '${policy.discoveryItemsHours} hours' AND offer_id IS NULL${scope}`),
    count(`SELECT count(*)::bigint AS n FROM offers WHERE status IN ('ARCHIVED','REJECTED','DUPLICATE_MERGED') AND updated_at<now()-interval '${policy.archivedOffersDays} days'${scope}`),
    count(`SELECT count(*)::bigint AS n FROM publications WHERE status='CANCELLED' AND created_at<now()-interval '${policy.cancelledPublicationsDays} days'${scope}`),
    count(`SELECT count(*)::bigint AS n FROM webhook_events WHERE created_at<now()-interval '${policy.webhookEventsDays} days'${scope}`)
  ]);
  return {
    mode:policy.mode,policy,accountId,
    candidates:{discoverySnapshots:snapshots,discoveryItems:items,archivedOffers:offers,cancelledPublications:publications,webhookEvents:webhooks},
    totalCandidates:snapshots+items+offers+publications+webhooks,
    note:'Descoberta 48h ativa por decisão de Emerson (2026-12-26); preview só conta candidatos, o expurgo roda no cron horário em lote limitado.'
  };
}

// Status de backup do readiness (correção 2026-12-29, Frente 3 aprovada
// por Emerson): o backup oficial é EXTERNO desde 2026-12-27 (cron interno
// desligado; a rotina externa gera, baixa, verifica a restauração isolada
// e apaga a cópia interna). O readiness só enxerga operational_backups,
// ou seja, cópias internas transitórias/manuais — lastComplete=null e
// running=0 é o estado normal do desenho, não falha. Antes, alert era
// !last||ageHours>48 e ficava true para sempre (alerta cosmético falso,
// mesma classe do CRITICAL falso de storage corrigido na Frente 2).
// Alerta de verdade aqui só cobre o que esta medição pode provar:
// geração interna travada (RUNNING, sha256='', há mais de 24h — o ciclo
// diário externo já deveria ter avançado/concluído) e falha da própria
// checagem (tratada no catch de api/readiness.js). O frescor da cópia
// externa NÃO é visível daqui: quem prova é a rotina externa diária
// (manifesto + verificação isolada); alert=false nunca significa
// "backup externo em dia", significa "nenhuma cópia interna travada".
export const BACKUP_RUNNING_STUCK_HOURS=24;
export function backupStatusFrom({lastComplete=null,running=0,oldestRunningAt=null,now=Date.now()}={}){
  const ageHours=lastComplete?Math.round((now-new Date(lastComplete.createdAt))/360000)/10:null;
  const runningAgeHours=oldestRunningAt?Math.round((now-new Date(oldestRunningAt))/360000)/10:null;
  const alertReasons=[];
  if(running>0&&runningAgeHours!==null&&runningAgeHours>BACKUP_RUNNING_STUCK_HOURS){
    alertReasons.push({code:'BACKUP_RUNNING_STUCK',running,runningAgeHours,stuckHours:BACKUP_RUNNING_STUCK_HOURS});
  }
  return {
    mode:'EXTERNAL',scope:'INTERNAL_COPIES_ONLY',
    lastComplete,ageHours,running,oldestRunningAt,runningAgeHours,
    alert:alertReasons.length>0,alertReasons,
    retention:'14 diários + 4 semanais (preview)',
    note:'Backup oficial é externo (rotina diária fora do Hatchable, cópia interna apagada após verificação). Ausência de cópia interna é o desenho, não falha; o frescor da cópia externa é provado pela rotina externa, não por esta medição.'
  };
}
