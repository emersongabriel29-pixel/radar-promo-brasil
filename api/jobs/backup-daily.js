import { runDailyBackup } from 'lib/backups.js';
import { getStorageQuota, retentionPreview } from 'lib/data-limits.js';

// Backup interno DESLIGADO como rotina automática em 2026-12-27 (ordem de
// Emerson): o [[cron]] backup-daily saiu do hatchable.toml para não
// recriar o acúmulo no storage. O backup definitivo é externo com rotação
// (14 diárias locais + 4 semanais no Drive); a rotina externa gera sob
// demanda via POST /api/backups, avança por esta rota, baixa e apaga o
// interno via DELETE /api/backups. Esta rota nunca inicia backup novo.
export const access = 'scheduler';
export const methods = ['POST'];

export default async function handler(req, res) {
  const backup = await runDailyBackup();
  let storageQuota = null, retention = null;
  try { storageQuota = await getStorageQuota(); } catch { storageQuota = { status: 'UNKNOWN', alerts: [{ code: 'QUOTA_CHECK_FAILED' }] }; }
  try { retention = await retentionPreview(); } catch { retention = { mode: 'PREVIEW_ONLY', error: 'RETENTION_PREVIEW_FAILED' }; }
  return res.json({ ok: true, job: 'backup-daily', ...backup, storageQuota, retention });
}
