import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
process.env.PGLITE_DATA_DIR=':memory:';
process.env.STANDALONE_SCHEDULER_ENABLED='false';
const {db,getDb}=await import('../hatchable/index.js');
const {getOrCreateAccount}=await import('../lib/accounts.js');
const {startChunkedBackup,advanceChunkedBackup,pruneBackups,BACKUP_RETENTION_POLICY}=await import('../lib/backups.js');
const {getStorageQuota,quotaStatus,retentionPreview,RETENTION_POLICY,SUPABASE_FREE_STORAGE_LIMIT_MB,backupStatusFrom,BACKUP_RUNNING_STUCK_HOURS}=await import('../lib/data-limits.js');
const {verifyBackup}=await import('../scripts/verify-backup.mjs');
let account;
test.before(async()=>{
  await getDb();
  account=await getOrCreateAccount({id:'backup-limits-owner'});
  // 10.200 linhas sintéticas numa tabela só: acima do antigo teto de
  // 10 mil linhas/tabela que quebrava o export da conta real.
  await db.query(`INSERT INTO affiliate_discovery_snapshots(id,account_id,marketplace,kind,external_id,price_cents,captured_at)
    SELECT 'snap-bk-'||g,$1,'SHOPEE','PRODUCT','ext-'||g,1000+g,now() FROM generate_series(1,10100) g`,[account.id]);
  // 100 snapshots antigos com um mais novo da mesma identidade (candidatos
  // à retenção) e 5 itens de descoberta não vistos há 100 dias.
  await db.query(`INSERT INTO affiliate_discovery_snapshots(id,account_id,marketplace,kind,external_id,price_cents,captured_at)
    SELECT 'snap-old-'||g,$1,'SHOPEE','PRODUCT','ext-'||g,900+g,now()-interval '100 days' FROM generate_series(1,100) g`,[account.id]);
  await db.query(`INSERT INTO affiliate_discovery_items(id,account_id,marketplace,kind,external_id,first_seen_at,last_seen_at)
    SELECT 'item-old-'||g,$1,'SHOPEE','PRODUCT','old-'||g,now()-interval '100 days',now()-interval '100 days' FROM generate_series(1,5) g`,[account.id]);
});
test.after(async()=>{await (await getDb()).close();});

test('backup v3 em partes passa de 10 mil linhas/tabela, retoma do checkpoint e restaura isolado',async()=>{
  const started=await startChunkedBackup(account.id);
  assert.equal(started.status,'RUNNING');
  let manifest=await advanceChunkedBackup(account.id,started.id,{maxParts:3,partRows:1000});
  assert.equal(manifest.status,'RUNNING');
  assert.equal(manifest.parts.length,3);
  for(let i=0;i<30&&manifest.status!=='COMPLETE';i++){
    manifest=await advanceChunkedBackup(account.id,started.id,{maxParts:5,partRows:1000});
  }
  assert.equal(manifest.status,'COMPLETE');
  assert.equal(manifest.rowCounts.affiliate_discovery_snapshots,10200);
  assert.ok(manifest.parts.filter(p=>p.table==='affiliate_discovery_snapshots').length>=11);
  assert.ok(manifest.sha256);
  // Monta manifesto+partes do storage standalone e restaura no verificador.
  const base=path.resolve(process.cwd(),'public','uploads');
  const parts=[];
  for(const part of manifest.parts)parts.push(JSON.parse(await fs.readFile(path.join(base,part.key),'utf8')));
  const verified=await verifyBackup({manifest,parts});
  assert.equal(verified.restored,true);
  assert.equal(verified.version,3);
  assert.equal(verified.tables,manifest.tableOrder.length);
  assert.equal(verified.rowCounts.affiliate_discovery_snapshots,10200);
  const tampered=structuredClone(parts);
  const target=tampered.find(p=>p.table==='affiliate_discovery_snapshots');
  target.rows[0].price_cents=1;
  await assert.rejects(()=>verifyBackup({manifest,parts:tampered}),/tamper|manifesto/);
  const other=structuredClone(parts);
  other.find(p=>p.table==='accounts').rows[0].id='outra-conta';
  await assert.rejects(()=>verifyBackup({manifest,parts:other}),/tamper|manifesto|outra conta/);
});

test('quota mede tabelas/bytes e alerta antes do teto; preview mede a regra 48h',async()=>{
  assert.equal(quotaStatus({tables:68,tableLimit:50,bytes:100,storageLimitBytes:0}).status,'CRITICAL');
  assert.equal(quotaStatus({tables:40,tableLimit:50,bytes:80,storageLimitBytes:100}).status,'WARNING');
  assert.equal(quotaStatus({tables:10,tableLimit:50,bytes:10,storageLimitBytes:100}).status,'OK');
  assert.equal(quotaStatus({tables:10,tableLimit:50,bytes:10,storageLimitBytes:0}).status,'UNKNOWN_STORAGE_LIMIT');
  const quota=await getStorageQuota();
  assert.ok(quota.tables>=60);
  assert.ok(quota.bytes>0);
  assert.ok(quota.largestTables.length>=1);
  // Ambiente local/standalone roteia Hatchable: teto de 50 tabelas vale.
  assert.equal(quota.provider,'HATCHABLE');
  assert.equal(quota.tableLimit,50);
  assert.ok(quota.alerts.some(a=>a.code==='TABLE_LIMIT_EXCEEDED'));
  const preview=await retentionPreview({accountId:account.id});
  assert.equal(preview.mode,'ACTIVE_48H');
  assert.equal(preview.policy.discoverySnapshotsHours,48);
  assert.equal(preview.candidates.discoverySnapshots,100);
  assert.equal(preview.candidates.discoveryItems,5);
  // Preview não apaga nada.
  assert.equal((await db.query('SELECT count(*)::int AS n FROM affiliate_discovery_snapshots WHERE account_id=$1',[account.id])).rows[0].n,10200);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM affiliate_discovery_items WHERE account_id=$1',[account.id])).rows[0].n,5);
});

test('quota rotula por provedor: limite de tabelas só no Hatchable, bytes vs 500 MB no Supabase',async()=>{
  // Números reais do readiness de 2026-12-29 (banco vivo Supabase):
  // 68 tabelas, 385.892.352 bytes. Contra o teto Hatchable era CRITICAL
  // falso; contra os 500 MB do Supabase (500*1024*1024) é ~73,6%.
  const supabaseLimitBytes=SUPABASE_FREE_STORAGE_LIMIT_MB*1024*1024;
  assert.equal(supabaseLimitBytes,524288000);
  const supa=quotaStatus({provider:'SUPABASE',tables:68,tableLimit:50,bytes:385892352,storageLimitBytes:supabaseLimitBytes});
  assert.equal(supa.status,'WARNING');
  assert.equal(supa.tableRatio,null);
  assert.ok(!supa.alerts.some(a=>a.code.startsWith('TABLE_LIMIT')));
  assert.deepEqual(supa.alerts.map(a=>a.code),['STORAGE_NEAR_LIMIT']);
  assert.equal(supa.storagePercent,73.6);
  const hatch=quotaStatus({provider:'HATCHABLE',tables:68,tableLimit:50,bytes:385892352,storageLimitBytes:0});
  assert.equal(hatch.status,'CRITICAL');
  assert.deepEqual(hatch.alerts.map(a=>a.code),['TABLE_LIMIT_EXCEEDED']);
  // Supabase folgado não alerta; Supabase estourado alerta de verdade.
  assert.equal(quotaStatus({provider:'SUPABASE',tables:68,tableLimit:null,bytes:100*1024*1024,storageLimitBytes:supabaseLimitBytes}).status,'OK');
  const supaCritical=quotaStatus({provider:'SUPABASE',tables:68,tableLimit:null,bytes:480*1024*1024,storageLimitBytes:supabaseLimitBytes});
  assert.equal(supaCritical.status,'CRITICAL');
  assert.deepEqual(supaCritical.alerts.map(a=>a.code),['STORAGE_CRITICAL']);
  // getStorageQuota com provedor Supabase: sem teto de tabelas, teto de
  // bytes 500 MB, contagem de tabelas inalterada (nada apagado).
  const quotaSupa=await getStorageQuota(db,'SUPABASE');
  assert.equal(quotaSupa.provider,'SUPABASE');
  assert.equal(quotaSupa.tableLimit,null);
  assert.equal(quotaSupa.tableRatio,null);
  assert.equal(quotaSupa.storageLimitMb,500);
  assert.equal(quotaSupa.storageLimitBytes,524288000);
  assert.ok(quotaSupa.tables>=60);
  assert.ok(!quotaSupa.alerts.some(a=>a.code.startsWith('TABLE_LIMIT')));
});

test('expurgo de backups antigos é preview por padrão e respeita a retenção definida',async()=>{
  assert.equal(BACKUP_RETENTION_POLICY.keepDaily,14);
  assert.equal(BACKUP_RETENTION_POLICY.keepWeekly,4);
  const preview=await pruneBackups(account.id);
  assert.equal(preview.apply,false);
  assert.equal(preview.removed,0);
  assert.ok(preview.totalComplete>=1);
  assert.equal(preview.candidates.length,0);
});

test('backupStatus: sem cópia interna é o desenho externo, não alerta (Frente 3)',async()=>{
  const now=Date.parse('2026-12-29T18:52:56Z');
  // Estado real de 2026-12-29: cópia interna apagada após verificação
  // externa, nada em andamento. Antes: alert=true para sempre.
  const normal=backupStatusFrom({lastComplete:null,running:0,oldestRunningAt:null,now});
  assert.equal(normal.mode,'EXTERNAL');
  assert.equal(normal.scope,'INTERNAL_COPIES_ONLY');
  assert.equal(normal.alert,false);
  assert.deepEqual(normal.alertReasons,[]);
  assert.equal(normal.ageHours,null);
  // Geração em andamento dentro do ciclo diário não alerta.
  const runningFresh=backupStatusFrom({lastComplete:null,running:1,oldestRunningAt:new Date(now-3600000).toISOString(),now});
  assert.equal(runningFresh.alert,false);
  assert.equal(runningFresh.runningAgeHours,1);
  // RUNNING travado além do ciclo diário alerta de verdade.
  assert.equal(BACKUP_RUNNING_STUCK_HOURS,24);
  const stuck=backupStatusFrom({lastComplete:null,running:1,oldestRunningAt:new Date(now-49*3600000).toISOString(),now});
  assert.equal(stuck.alert,true);
  assert.deepEqual(stuck.alertReasons.map(r=>r.code),['BACKUP_RUNNING_STUCK']);
  assert.equal(stuck.runningAgeHours,49);
  // Cópia interna completa antiga (manual/transitória) é exposta com a
  // idade, sem virar alerta falso de "sem backup": o oficial é externo.
  const internalOld=backupStatusFrom({lastComplete:{id:'bk-1',bytes:69723191,createdAt:new Date(now-72*3600000).toISOString()},running:0,oldestRunningAt:null,now});
  assert.equal(internalOld.alert,false);
  assert.equal(internalOld.ageHours,72);
  assert.equal(internalOld.lastComplete.id,'bk-1');
});
