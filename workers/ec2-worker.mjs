// Worker EC2 do Radar Promo Brasil (migracao de responsabilidades, fases 2-5).
// Roda um job existente de api/jobs/ fora do Hatchable, contra o Supabase.
// Padrao: dry-run (sem efeito). Live exige --live E RADAR_WORKER_OWNER=ec2
// (dono unico por rotina; nenhum agendamento duplicado com o Hatchable).
// Segredos vem do ambiente (/etc/radar-worker/worker.env na EC2), nunca do repo.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const manifest = JSON.parse(fs.readFileSync(path.join(root, 'workers/ec2-jobs.json'), 'utf8'));

export function planRun(jobName, { live = false, env = process.env } = {}) {
  const job = manifest.jobs.find(j => j.name === jobName);
  if (!job) return { ok: false, error: `job_desconhecido:${jobName}`, known: manifest.jobs.map(j => j.name) };
  const missingEnv = job.requiredEnv.filter(name => !String(env[name] ?? '').trim());
  if (live && env.RADAR_WORKER_OWNER !== 'ec2') {
    return { ok: false, error: 'live_exige_RADAR_WORKER_OWNER=ec2', job: job.name, dryRun: true, missingEnv };
  }
  return { ok: true, job: job.name, route: job.route, phase: job.phase, dryRun: !live, missingEnv };
}

export async function runJob(jobName, { live = false, env = process.env, timeoutMs = 10 * 60 * 1000 } = {}) {
  const plan = planRun(jobName, { live, env });
  if (!plan.ok) return plan;
  if (plan.missingEnv.length) return { ...plan, ok: false, error: 'env_ausente', hint: 'Provisionar nomes listados em /etc/radar-worker/worker.env (valores nunca no repo/chat).' };
  const module = await import(pathToFileURL(path.join(root, 'api/jobs', `${jobName}.js`)));
  if (typeof module.default !== 'function' || module.access !== 'scheduler') {
    return { ...plan, ok: false, error: 'contrato_scheduler_ausente' };
  }
  let status = 200; let payload = null;
  const req = { method: 'POST', headers: {}, query: {}, body: plan.dryRun ? { dryRun: true } : {} };
  const res = {
    status(code) { status = code; return this; },
    json(body) { payload = body; return this; },
    send(body) { payload = body; return this; }
  };
  const started = Date.now();
  await Promise.race([
    module.default(req, res),
    new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'WORKER_TIMEOUT' })), timeoutMs))
  ]);
  return { ...plan, ok: status < 400, status, elapsedMs: Date.now() - started, result: payload };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [jobName, ...flags] = process.argv.slice(2);
  runJob(jobName, { live: flags.includes('--live') })
    .then(out => { console.log(JSON.stringify(out)); process.exit(out.ok ? 0 : 1); })
    .catch(error => { console.log(JSON.stringify({ ok: false, job: jobName, error: error.code || error.name })); process.exit(1); });
}
