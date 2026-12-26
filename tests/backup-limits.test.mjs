import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
process.env.PGLITE_DATA_DIR=':memory:';
process.env.STANDALONE_SCHEDULER_ENABLED='false';
const {db,getDb}=await import('../hatchable/index.js');
const {getOrCreateAccount}=await import('../lib/accounts.js');
const {startChunkedBackup,advanceChunkedBackup,pruneBackups,BACKUP_RETENTION_POLICY}=await import('../lib/backups.js');
const {getStorageQuota,quotaStatus,retentionPreview,RETENTION_POLICY}=await import('../lib/data-limits.js');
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

test('quota mede tabelas/bytes e alerta antes do teto; retenção é só preview',async()=>{
  assert.equal(quotaStatus({tables:68,tableLimit:50,bytes:100,storageLimitBytes:0}).status,'CRITICAL');
  assert.equal(quotaStatus({tables:40,tableLimit:50,bytes:80,storageLimitBytes:100}).status,'WARNING');
  assert.equal(quotaStatus({tables:10,tableLimit:50,bytes:10,storageLimitBytes:100}).status,'OK');
  assert.equal(quotaStatus({tables:10,tableLimit:50,bytes:10,storageLimitBytes:0}).status,'UNKNOWN_STORAGE_LIMIT');
  const quota=await getStorageQuota();
  assert.ok(quota.tables>=60);
  assert.ok(quota.bytes>0);
  assert.ok(quota.largestTables.length>=1);
  assert.equal(quota.tableLimit,50);
  assert.ok(quota.alerts.some(a=>a.code==='TABLE_LIMIT_EXCEEDED'));
  const preview=await retentionPreview({accountId:account.id});
  assert.equal(preview.mode,'PREVIEW_ONLY');
  assert.equal(preview.policy.discoverySnapshotsDays,RETENTION_POLICY.discoverySnapshotsDays);
  assert.equal(preview.candidates.discoverySnapshots,100);
  assert.equal(preview.candidates.discoveryItems,5);
  // Preview não apaga nada.
  assert.equal((await db.query('SELECT count(*)::int AS n FROM affiliate_discovery_snapshots WHERE account_id=$1',[account.id])).rows[0].n,10200);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM affiliate_discovery_items WHERE account_id=$1',[account.id])).rows[0].n,5);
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
