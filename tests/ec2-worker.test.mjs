import test from 'node:test';
import assert from 'node:assert/strict';
import { manifest, planRun } from '../workers/ec2-worker.mjs';

test('manifesto EC2: dono unico, jobs conhecidos, sem segredo embutido', () => {
  assert.equal(manifest.owner, 'ec2');
  assert.deepEqual(manifest.jobs.map(j => j.name),
    ['shopee', 'aliexpress', 'lomadee', 'autopilot', 'telegram', 'offer-expiry-48h', 'price-history-snapshot', 'api-health']);
  for (const job of manifest.jobs) {
    assert.match(job.route, /^\/api\/jobs\//);
    assert.ok(job.requiredEnv.includes('SUPABASE_DB_BRIDGE_SECRET'));
  }
});

test('padrao e dry-run; live exige RADAR_WORKER_OWNER=ec2', () => {
  assert.equal(planRun('telegram', { env: {} }).dryRun, true);
  assert.equal(planRun('telegram', { live: true, env: {} }).ok, false);
  const live = planRun('telegram', { live: true, env: { RADAR_WORKER_OWNER: 'ec2' } });
  assert.equal(live.ok, true);
  assert.equal(live.dryRun, false);
});

test('env ausente e reportado por nome, nunca por valor', () => {
  const plan = planRun('shopee', { env: { SUPABASE_DB_BRIDGE_SECRET: 'x' } });
  assert.ok(!plan.missingEnv.includes('SUPABASE_DB_BRIDGE_SECRET'));
  assert.ok(plan.missingEnv.includes('CONNECTOR_ENCRYPTION_KEY'));
  assert.equal(planRun('inexistente', { env: {} }).ok, false);
});
