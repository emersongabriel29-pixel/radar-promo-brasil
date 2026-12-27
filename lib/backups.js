import { storage } from 'hatchable';
import { db } from 'lib/radar-db.js';
export const LEGACY_BACKUP_TABLES=['accounts','account_settings','account_security_settings','categories','marketplace_rules','promo_groups','whatsapp_connections','telegram_connections','storefront_settings','subscriptions','social_connections','monitors','queues','schedules','offers','offer_price_history','autopilot_rules','publications','click_events','lead_events','lead_costs','affiliate_sales','coupons','content_assets','growth_campaigns','marketplace_connections','account_integration_health','connector_credential_bindings','media_generation_jobs','social_autopilot_settings','social_posts','privacy_requests','security_events','messaging_compliance_events','activity_log','webhook_events'];
// Kept for compatibility with callers and v1 archives; new exports discover account tables.
export const BACKUP_TABLES=LEGACY_BACKUP_TABLES;

// Retenção definida do backup diário (frente B, 2026-12-26): manter os 14
// backups diários completos mais recentes por conta (≈2 semanas) e o mais
// recente de cada uma das 4 semanas anteriores a essa janela. O expurgo só
// roda com apply=true explícito; o job diário reporta em preview.
export const BACKUP_RETENTION_POLICY={keepDaily:14,keepWeekly:4,mode:'PREVIEW_BY_DEFAULT'};
// Tamanho de página do export: cada consulta fica muito abaixo do teto de
// 64 MB por db.query e do isolate de 128 MB da hospedagem, mesmo nas tabelas
// de descoberta (~2,7 KB/linha medidos em 2026-12-26).
export const BACKUP_PAGE_ROWS=1000;
export const BACKUP_PART_ROWS=1000;
const MAX_FILE_BYTES=8*1024*1024;
const MAX_FILES_BYTES=64*1024*1024;

export async function accountBackupTables(connection=db){
  const discovered=(await connection.query("SELECT DISTINCT table_name FROM information_schema.columns WHERE table_schema=current_schema() AND column_name='account_id' ORDER BY table_name")).rows;
  const names=new Set(['accounts',...discovered.map(x=>x.table_name)]);
  if([...names].some(x=>!/^[a-z_][a-z0-9_]*$/.test(x)))throw new Error('Nome de tabela inválido no schema de backup.');
  // Sem JOIN em information_schema: na hospedagem o join estoura o
  // statement timeout (~5s) e o backup nem nasce. Consultas separadas
  // rápidas, junção em memória.
  const fkConstraints=(await connection.query("SELECT constraint_name,unique_constraint_name FROM information_schema.referential_constraints WHERE constraint_schema=current_schema()")).rows;
  const keyUsage=(await connection.query("SELECT constraint_name,table_name FROM information_schema.key_column_usage WHERE table_schema=current_schema()")).rows;
  const referencedUsage=(await connection.query("SELECT constraint_name,table_name FROM information_schema.constraint_column_usage WHERE table_schema=current_schema()")).rows;
  const tableByConstraint=new Map(keyUsage.map(x=>[x.constraint_name,x.table_name]));
  const referencedByConstraint=new Map(referencedUsage.map(x=>[x.constraint_name,x.table_name]));
  // FK composta de isolamento (account_id,id) referencia índice único, não
  // constraint: unique_constraint_name vem NULL e a aresta sumia da ordem
  // topológica (schedules antes de promo_groups -> restauração quebrava na
  // FK). constraint_column_usage indexado pelo nome da própria FK aponta a
  // tabela referenciada; o nome da constraint única é só fallback.
  const references=fkConstraints.map(fk=>({table_name:tableByConstraint.get(fk.constraint_name),referenced_table:referencedByConstraint.get(fk.constraint_name)||referencedByConstraint.get(fk.unique_constraint_name)})).filter(x=>x.table_name&&x.referenced_table);
  const remaining=new Set(names),order=[];
  while(remaining.size){
    const ready=[...remaining].filter(name=>!references.some(fk=>fk.table_name===name&&fk.referenced_table!==name&&names.has(fk.referenced_table)&&remaining.has(fk.referenced_table))).sort((a,b)=>{
      const rank=x=>LEGACY_BACKUP_TABLES.includes(x)?LEGACY_BACKUP_TABLES.indexOf(x):100;
      return rank(a)-rank(b)||a.localeCompare(b);
    });
    if(!ready.length)throw Object.assign(new Error('Dependência cíclica exige exportação da hospedagem.'),{status:413});
    for(const name of ready){order.push(name);remaining.delete(name);}
  }
  return order;
}

// Chave primária simples por tabela (para paginação keyset estável). Tabelas
// sem PK simples caem para OFFSET ordenado por ctid.
export async function backupPrimaryKeys(connection=db){
  // Idem: sem JOIN (statement timeout). PK = constraint alvo de FK
  // (unique_constraint_name) terminada em _pkey, colunas via key_column_usage.
  const fkConstraints=(await connection.query("SELECT unique_constraint_name FROM information_schema.referential_constraints WHERE constraint_schema=current_schema()")).rows;
  const pkNames=new Set(fkConstraints.map(x=>x.unique_constraint_name).filter(n=>n&&n.endsWith('_pkey')));
  const rows=(await connection.query("SELECT constraint_name,table_name,column_name,ordinal_position FROM information_schema.key_column_usage WHERE table_schema=current_schema()")).rows
    .filter(x=>pkNames.has(x.constraint_name))
    .sort((a,b)=>a.table_name.localeCompare(b.table_name)||a.ordinal_position-b.ordinal_position);
  const byTable=new Map();
  for(const row of rows){if(!byTable.has(row.table_name))byTable.set(row.table_name,[]);byTable.get(row.table_name).push(row.column_name);}
  const single=new Map();
  for(const [table,cols] of byTable)if(cols.length===1&&/^[a-z_][a-z0-9_]*$/.test(cols[0]))single.set(table,cols[0]);
  return single;
}

export async function sha256(data){const bytes=await crypto.subtle.digest('SHA-256',data);return Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,'0')).join('');}
function base64(data){let s='';for(const b of data)s+=String.fromCharCode(b);return btoa(s);}
const scopeColumn=table=>table==='accounts'?'id':'account_id';

// Uma página de uma tabela da conta, já como objetos JSON (to_jsonb evita
// BigInt/Date crus do driver). cursor = último valor da PK da página
// anterior (keyset) ou offset numérico quando não há PK simples.
export async function backupTablePage(accountId,table,{pageRows=BACKUP_PAGE_ROWS,cursor=null,primaryKeys=null,connection=db}={}){
  if(!/^[a-z_][a-z0-9_]*$/.test(table))throw new Error('Nome de tabela inválido no backup.');
  const pk=(primaryKeys||await backupPrimaryKeys(connection)).get(table)||null;
  const scope=scopeColumn(table);
  let rows,nextCursor=null;
  if(pk){
    const sql=cursor===null||cursor===undefined
      ?`SELECT to_jsonb(t) AS row FROM ${table} t WHERE t.${scope}=$1 ORDER BY t.${pk} LIMIT $2`
      :`SELECT to_jsonb(t) AS row FROM ${table} t WHERE t.${scope}=$1 AND t.${pk}>$3 ORDER BY t.${pk} LIMIT $2`;
    const params=cursor===null||cursor===undefined?[accountId,pageRows]:[accountId,pageRows,cursor];
    rows=(await connection.query(sql,params)).rows.map(x=>x.row);
    if(rows.length===pageRows)nextCursor=rows[rows.length-1][pk];
  }else{
    const offset=Number(cursor||0);
    rows=(await connection.query(`SELECT to_jsonb(t) AS row FROM ${table} t WHERE t.${scope}=$1 ORDER BY t.ctid LIMIT $2 OFFSET $3`,[accountId,pageRows,offset])).rows.map(x=>x.row);
    if(rows.length===pageRows)nextCursor=offset+rows.length;
  }
  return {rows,nextCursor,done:nextCursor===null};
}

// Snapshot em memória (portabilidade e contas pequenas). Pagina todas as
// tabelas sem o antigo teto de 10 mil linhas/tabela; para a conta real
// (centenas de milhares de linhas de descoberta) use o backup em partes
// (createAccountBackup/startChunkedBackup), que não segura tudo no isolate.
export async function accountSnapshot(accountId,{portable=false,includeFiles=false,pageRows=BACKUP_PAGE_ROWS}={}){
  const backupTables=await accountBackupTables();
  const primaryKeys=await backupPrimaryKeys();
  const tables={};
  for(const table of backupTables){
    const rows=[];let cursor=null;
    for(;;){
      const page=await backupTablePage(accountId,table,{pageRows,cursor,primaryKeys});
      rows.push(...page.rows);
      if(page.done)break;
      cursor=page.nextCursor;
    }
    tables[table]=rows;
  }
  if(!tables.accounts?.length)throw Object.assign(new Error('Conta não encontrada.'),{status:404});
  const rowCounts=Object.fromEntries(Object.entries(tables).map(([k,v])=>[k,v.length]));
  if(portable){
    for(const rows of Object.values(tables))for(const row of rows)for(const key of Object.keys(row))if(/token|secret|verifier|password|credential|encrypted|_enc$|nonce|key_last4/i.test(key))delete row[key];
    delete tables.connector_credential_bindings;delete rowCounts.connector_credential_bindings;
    for(const row of tables.webhook_events||[])delete row.response;
  }
  const files=[];
  if(includeFiles){
    const keys=new Set([...(tables.offers||[]),...(tables.publications||[]),...(tables.social_posts||[])].map(x=>x.image_storage_key).concat((tables.media_generation_jobs||[]).map(x=>x.storage_key)).filter(Boolean));
    let bytes=0;
    for(const key of keys){
      const object=await storage.get(key),data=object.buffer instanceof Uint8Array?object.buffer:new Uint8Array(object.buffer);bytes+=data.byteLength;
      if(bytes>MAX_FILE_BYTES)throw Object.assign(new Error('Uploads acima de 8 MiB. Use a exportação completa da hospedagem.'),{status:413});
      files.push({key,contentType:object.contentType,sha256:await sha256(data),base64:base64(data)});
    }
  }
  return {format:'radar-account-backup',version:2,schemaVersion:2,tableOrder:backupTables.filter(name=>Object.hasOwn(tables,name)),coverage:{mode:'ACCOUNT_SCOPED_TABLES',includedTables:Object.keys(tables).length,completeAccountTables:!portable},scope:'ACCOUNT',accountId,createdAt:new Date().toISOString(),portable,rowCounts,tables,files,excluded:['platform identity','platform secrets','temporary OAuth states','scheduler tasks','project-wide tables without account_id','prior backup objects'],restorePolicy:'ISOLATED_DATABASE_ONLY'};
}

// ---------------------------------------------------------------------------
// Backup em partes (formato v3): manifesto + arquivos part-NNNN.json no
// storage, retomável entre execuções. Cada avanço processa um orçamento
// limitado de partes e persiste o checkpoint no manifesto, então uma conta
// com 316 mil linhas de descoberta não precisa caber num único isolate.
// operational_backups.sha256 fica '' enquanto RUNNING e vira o hash do
// manifesto final ao concluir; bytes/row_counts acompanham o progresso.
// ---------------------------------------------------------------------------
const manifestKey=(accountId,id)=>'backups/'+accountId+'/'+id+'/manifest.json';
const partKey=(accountId,id,index)=>'backups/'+accountId+'/'+id+'/part-'+String(index).padStart(4,'0')+'.json';
async function readManifest(accountId,id){
  const object=await storage.get(manifestKey(accountId,id));
  const bytes=object.buffer instanceof Uint8Array?object.buffer:new Uint8Array(object.buffer);
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function writeManifest(manifest){
  manifest.updatedAt=new Date().toISOString();
  const data=new TextEncoder().encode(JSON.stringify(manifest));
  await storage.put(manifestKey(manifest.accountId,manifest.id),data,'application/json');
  await db.query('UPDATE operational_backups SET sha256=$3,bytes=$4,row_counts=$5 WHERE id=$1 AND account_id=$2',
    [manifest.id,manifest.accountId,manifest.status==='COMPLETE'?manifest.sha256:'',manifest.bytes,JSON.stringify(manifest.rowCounts)]);
  return manifest;
}
export async function startChunkedBackup(accountId){
  const account=(await db.query('SELECT id FROM accounts WHERE id=$1',[accountId])).rows[0];
  if(!account)throw Object.assign(new Error('Conta não encontrada.'),{status:404});
  const tableOrder=await accountBackupTables();
  const id=crypto.randomUUID();
  const manifest={
    format:'radar-account-backup',version:3,schemaVersion:3,id,scope:'ACCOUNT',accountId,
    createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),status:'RUNNING',portable:false,
    tableOrder,coverage:{mode:'ACCOUNT_SCOPED_TABLES',includedTables:tableOrder.length,completeAccountTables:true},
    rowCounts:Object.fromEntries(tableOrder.map(t=>[t,0])),parts:[],files:[],skippedFiles:[],bytes:0,sha256:'',
    state:{tableIndex:0,cursor:null,filesDone:false,fileKeys:null,fileIndex:0,filesBytes:0},
    excluded:['platform identity','platform secrets','temporary OAuth states','scheduler tasks','project-wide tables without account_id','prior backup objects'],
    restorePolicy:'ISOLATED_DATABASE_ONLY',retention:BACKUP_RETENTION_POLICY
  };
  await db.query('INSERT INTO operational_backups(id,account_id,storage_key,sha256,bytes,row_counts) VALUES($1,$2,$3,$4,$5,$6)',
    [id,accountId,manifestKey(accountId,id),'',0,JSON.stringify(manifest.rowCounts)]);
  const data=new TextEncoder().encode(JSON.stringify(manifest));
  await storage.put(manifestKey(accountId,id),data,'application/json');
  return manifest;
}

async function backupFileKeys(accountId,tableOrder){
  const sources=[['offers','image_storage_key'],['publications','image_storage_key'],['social_posts','image_storage_key'],['media_generation_jobs','storage_key']];
  const keys=new Set();
  for(const [table,column] of sources){
    if(!tableOrder.includes(table))continue;
    const rows=(await db.query(`SELECT DISTINCT ${column} AS key FROM ${table} WHERE account_id=$1 AND ${column} IS NOT NULL AND ${column}<>''`,[accountId])).rows;
    for(const row of rows)keys.add(row.key);
  }
  return [...keys].sort();
}

// Avança um backup em andamento dentro do orçamento (partes por execução).
// Idempotente por checkpoint: repetir após falha reescreve no máximo a
// última parte, com o mesmo índice/chave.
export async function advanceChunkedBackup(accountId,id,{maxParts=20,partRows=BACKUP_PART_ROWS}={}){
  const manifest=await readManifest(accountId,id);
  if(manifest.accountId!==accountId)throw Object.assign(new Error('Backup de outra conta.'),{status:403});
  if(manifest.status==='COMPLETE')return manifest;
  const primaryKeys=await backupPrimaryKeys();
  let written=0;
  while(written<maxParts){
    const state=manifest.state;
    if(state.tableIndex<manifest.tableOrder.length){
      const table=manifest.tableOrder[state.tableIndex];
      const page=await backupTablePage(accountId,table,{pageRows:partRows,cursor:state.cursor,primaryKeys});
      if(page.rows.length){
        const index=manifest.parts.length+1;
        const data=new TextEncoder().encode(JSON.stringify({table,rows:page.rows}));
        await storage.put(partKey(accountId,id,index),data,'application/json');
        manifest.parts.push({key:partKey(accountId,id,index),table,rows:page.rows.length,bytes:data.byteLength,sha256:await sha256(data)});
        manifest.rowCounts[table]+=page.rows.length;
        manifest.bytes+=data.byteLength;
        written++;
      }
      if(page.done){state.tableIndex++;state.cursor=null;}
      else state.cursor=page.nextCursor;
      // Checkpoint a cada parte: timeout no meio do orçamento não perde
      // o avanço já gravado no storage.
      await writeManifest(manifest);
      continue;
    }
    if(!state.filesDone){
      if(state.fileKeys===null)state.fileKeys=await backupFileKeys(accountId,manifest.tableOrder);
      if(state.fileIndex>=state.fileKeys.length){state.filesDone=true;continue;}
      const key=state.fileKeys[state.fileIndex++];
      try{
        const object=await storage.get(key),data=object.buffer instanceof Uint8Array?object.buffer:new Uint8Array(object.buffer);
        if(data.byteLength>MAX_FILE_BYTES||state.filesBytes+data.byteLength>MAX_FILES_BYTES){
          manifest.skippedFiles.push({key,bytes:data.byteLength,reason:'FILE_TOO_LARGE_FOR_BACKUP'});
          continue;
        }
        const index=manifest.parts.length+1;
        const entry={key,contentType:object.contentType,sha256:await sha256(data),base64:base64(data)};
        const part=new TextEncoder().encode(JSON.stringify({table:null,files:[entry]}));
        await storage.put(partKey(accountId,id,index),part,'application/json');
        manifest.parts.push({key:partKey(accountId,id,index),table:null,rows:0,bytes:part.byteLength,sha256:await sha256(part)});
        manifest.files.push({key,contentType:object.contentType,sha256:entry.sha256,bytes:data.byteLength});
        manifest.bytes+=part.byteLength;state.filesBytes+=data.byteLength;
        written++;
      }catch{
        manifest.skippedFiles.push({key,reason:'FILE_UNREADABLE'});
      }
      continue;
    }
    break;
  }
  const finished=manifest.state.tableIndex>=manifest.tableOrder.length&&manifest.state.filesDone;
  if(finished){
    if(!manifest.rowCounts.accounts)throw Object.assign(new Error('Conta não encontrada.'),{status:404});
    manifest.status='COMPLETE';
    manifest.completedAt=new Date().toISOString();
    // Hash final sobre os hashes das partes, na ordem: qualquer parte
    // adulterada ou faltante muda o sha256 do backup.
    manifest.sha256=await sha256(new TextEncoder().encode(manifest.parts.map(p=>p.sha256).join(':')));
    await writeManifest(manifest);
    await db.query("INSERT INTO security_events(account_id,event_type,severity,details) VALUES($1,'ACCOUNT_BACKUP_CREATED','INFO',$2)",
      [accountId,JSON.stringify({id,sha256:manifest.sha256,bytes:manifest.bytes,parts:manifest.parts.length,format:'v3-chunked'})]);
  }else{
    await writeManifest(manifest);
  }
  return manifest;
}

export function backupSummary(manifest){
  return {id:manifest.id,status:manifest.status,format:'radar-account-backup',version:manifest.version,
    sha256:manifest.sha256||null,bytes:manifest.bytes,rowCounts:manifest.rowCounts,
    parts:manifest.parts.length,tablesDone:Math.min(manifest.state.tableIndex,manifest.tableOrder.length),
    tablesTotal:manifest.tableOrder.length,skippedFiles:manifest.skippedFiles.length,
    downloadPath:'/api/backups?id='+encodeURIComponent(manifest.id)};
}

// Compatível com a rota existente: inicia e avança até concluir dentro de um
// orçamento generoso; contas grandes retornam status RUNNING e o job diário
// (ou nova chamada) continua do checkpoint.
export async function createAccountBackup(accountId,{maxParts=400,partRows=BACKUP_PART_ROWS}={}){
  const running=(await db.query("SELECT id FROM operational_backups WHERE account_id=$1 AND sha256='' ORDER BY created_at DESC LIMIT 1",[accountId])).rows[0];
  const manifest=running
    ?await advanceChunkedBackup(accountId,running.id,{maxParts,partRows})
    :await advanceChunkedBackup(accountId,(await startChunkedBackup(accountId)).id,{maxParts,partRows});
  return backupSummary(manifest);
}

// Expurgo por retenção: preview por padrão, nunca apaga sem apply=true e sem
// um backup completo mais novo preservado. Apaga manifesto/partes do storage
// quando o SDK oferece del; sem del, remove só o registro e reporta.
export async function pruneBackups(accountId,{apply=false,policy=BACKUP_RETENTION_POLICY,now=new Date()}={}){
  const rows=(await db.query("SELECT id,storage_key,sha256,bytes,created_at FROM operational_backups WHERE account_id=$1 AND sha256<>'' ORDER BY created_at DESC",[accountId])).rows;
  const keep=new Set(rows.slice(0,policy.keepDaily).map(r=>r.id));
  const weeklySeen=new Set();
  for(const row of rows.slice(policy.keepDaily)){
    const ageDays=(now-new Date(row.created_at))/86400000;
    const week=Math.floor(ageDays/7);
    if(week<policy.keepDaily/7+policy.keepWeekly&&!weeklySeen.has(week)){weeklySeen.add(week);keep.add(row.id);}
  }
  const candidates=rows.filter(r=>!keep.has(r.id));
  const result={apply,policy,totalComplete:rows.length,keep:keep.size,candidates:candidates.map(r=>({id:r.id,createdAt:r.created_at,bytes:r.bytes})),removed:0,storageDeleted:0,storageDeleteUnavailable:false};
  if(!apply||!candidates.length)return result;
  for(const row of candidates){
    if(row.storage_key.endsWith('/manifest.json')&&typeof storage.del==='function'){
      try{
        const manifest=await readManifest(accountId,row.id);
        for(const part of manifest.parts)await storage.del(part.key);
        await storage.del(row.storage_key);
        result.storageDeleted++;
      }catch{result.storageDeleteUnavailable=true;}
    }else if(typeof storage.del==='function'){
      try{await storage.del(row.storage_key);result.storageDeleted++;}catch{result.storageDeleteUnavailable=true;}
    }else result.storageDeleteUnavailable=true;
    await db.query('DELETE FROM operational_backups WHERE id=$1 AND account_id=$2',[row.id,accountId]);
    result.removed++;
  }
  return result;
}

// Exclusão de backup interno (fatia aprovada por Emerson em 2026-12-27):
// remove objetos do storage (partes + manifesto, ou o .json legado) e o
// registro, só dentro do prefixo backups/<account_id>/ da própria conta.
// A cópia definitiva é externa com rotação; backup interno não acumula.
export async function deleteInternalBackup(accountId, id) {
  const row = (await db.query(
    'SELECT id,storage_key,bytes FROM operational_backups WHERE id=$1 AND account_id=$2',
    [id, accountId])).rows[0];
  if (!row) throw Object.assign(new Error('Backup não encontrado.'), { status: 404 });
  const prefix = 'backups/' + accountId + '/';
  if (!String(row.storage_key).startsWith(prefix)) {
    throw Object.assign(new Error('Chave de backup fora do prefixo da conta.'), { status: 409 });
  }
  if (typeof storage.del !== 'function') {
    throw Object.assign(new Error('Exclusão de storage indisponível no SDK.'), { status: 501 });
  }
  let objectsDeleted = 0;
  if (row.storage_key.endsWith('/manifest.json')) {
    let manifest = null;
    try { manifest = await readManifest(accountId, id); } catch {}
    for (const part of manifest?.parts || []) {
      if (String(part.key).startsWith(prefix)) { await storage.del(part.key); objectsDeleted++; }
    }
  }
  await storage.del(row.storage_key); objectsDeleted++;
  await db.query('DELETE FROM operational_backups WHERE id=$1 AND account_id=$2', [id, accountId]);
  await db.query("INSERT INTO security_events(account_id,event_type,severity,details) VALUES($1,'ACCOUNT_BACKUP_DELETED','INFO',$2)",
    [accountId, JSON.stringify({ id, bytes: row.bytes, objectsDeleted })]);
  return { id, deleted: true, bytes: Number(row.bytes || 0), objectsDeleted };
}

// Rotina do job backup-daily: DESLIGADA como geradora automática em
// 2026-12-27 (ordem de Emerson; o cron saiu do hatchable.toml). O backup
// definitivo é externo com rotação e gera sob demanda via POST
// /api/backups, baixando e apagando o interno depois. Este job só retoma
// um backup já em andamento quando chamado explicitamente pela rotina
// externa; nunca inicia backup novo sozinho. Não coleta, não publica.
export async function runDailyBackup({maxPartsPerAccount=20,partRows=BACKUP_PART_ROWS}={}){
  const accounts=(await db.query("SELECT id FROM accounts WHERE status='ACTIVE' ORDER BY created_at")).rows;
  const results=[];
  for(const account of accounts){
    const running=(await db.query("SELECT id FROM operational_backups WHERE account_id=$1 AND sha256='' ORDER BY created_at DESC LIMIT 1",[account.id])).rows[0];
    let summary=null,action='EXTERNAL_ONLY_NO_NEW_BACKUP';
    if(running){summary=backupSummary(await advanceChunkedBackup(account.id,running.id,{maxParts:maxPartsPerAccount,partRows}));action='RESUMED';}
    const retention=await pruneBackups(account.id,{apply:false});
    results.push({accountId:account.id,action,backup:summary,retentionPreview:{totalComplete:retention.totalComplete,keep:retention.keep,candidates:retention.candidates.length}});
  }
  return {ok:true,accounts:results.length,results,retentionPolicy:BACKUP_RETENTION_POLICY};
}
