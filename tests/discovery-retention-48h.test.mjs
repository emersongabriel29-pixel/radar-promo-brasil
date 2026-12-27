import test from 'node:test';
import assert from 'node:assert/strict';
process.env.PGLITE_DATA_DIR=':memory:';
process.env.STANDALONE_SCHEDULER_ENABLED='false';
const {db,getDb}=await import('../hatchable/index.js');
const {getOrCreateAccount}=await import('../lib/accounts.js');
const {runDiscoveryRetention}=await import('../lib/discovery-retention.js');
let account;
test.before(async()=>{
  await getDb();
  account=await getOrCreateAccount({id:'retention-48h-owner'});
  await db.query(`INSERT INTO affiliate_discovery_snapshots(id,account_id,marketplace,kind,external_id,price_cents,captured_at) VALUES
    ('snap-velho',$1,'SHOPEE','PRODUCT','a',100,now()-interval '49 hours'),
    ('snap-novo',$1,'SHOPEE','PRODUCT','b',100,now()-interval '47 hours')`,[account.id]);
  await db.query(`INSERT INTO affiliate_discovery_items(id,account_id,marketplace,kind,external_id,first_seen_at,last_seen_at,offer_id) VALUES
    ('item-velho-livre',$1,'SHOPEE','PRODUCT','a',now()-interval '72 hours',now()-interval '49 hours',NULL),
    ('item-velho-vinculado',$1,'SHOPEE','PRODUCT','b',now()-interval '72 hours',now()-interval '49 hours','oferta-x'),
    ('item-novo-livre',$1,'SHOPEE','PRODUCT','c',now()-interval '2 hours',now()-interval '2 hours',NULL)`,[account.id]);
  await db.query(`INSERT INTO webhook_events(account_id,provider,event_key,action,created_at) VALUES
    ($1,'TEST','velho','x',now()-interval '61 days'),($1,'TEST','novo','x',now())`,[account.id]);
});
test.after(async()=>{await (await getDb()).close();});
test('descoberta 48h: sai vencido sem vínculo, fica vinculado e recente',async()=>{
  const r=await runDiscoveryRetention();
  assert.equal(r.deleted.snapshots,1);
  assert.equal(r.deleted.items,1);
  assert.equal(r.deleted.webhooks,1);
  assert.deepEqual(r.remaining,{snapshots:0,items:0,webhooks:0});
  const items=(await db.query('SELECT id FROM affiliate_discovery_items ORDER BY id')).rows.map(x=>x.id);
  assert.deepEqual(items,['item-novo-livre','item-velho-vinculado']);
  const again=await runDiscoveryRetention();
  assert.equal(again.deleted.total,0);
});
