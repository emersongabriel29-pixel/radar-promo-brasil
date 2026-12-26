import { runDailyBackup } from 'lib/backups.js';
import { getStorageQuota, retentionPreview } from 'lib/data-limits.js';

// Backup diário restaurável + limites gratuitos (frente B, 2026-12-26).
// ATIVADO por ordem explícita de Emerson em 2026-12-26: o [[cron]] em
// hatchable.toml ("backup-daily", 47 * * * * UTC) está ativo, sincronizado
// GitHub ↔ Hatchable. A cadência
// horária existe para retomar backups grandes do checkpoint (formato v3 em
// partes); o backup novo só nasce uma vez por dia por conta. Retenção de
// dados e expurgo de backups antigos rodam só em preview aqui. Não coleta,
// não publica, não envia mensagem, não apaga dado de produção, custo R$ 0.
export const access = 'scheduler';
export const methods = ['POST'];

export default async function handler(req, res) {
  const backup = await runDailyBackup();
  let storageQuota = null, retention = null;
  try { storageQuota = await getStorageQuota(); } catch { storageQuota = { status: 'UNKNOWN', alerts: [{ code: 'QUOTA_CHECK_FAILED' }] }; }
  try { retention = await retentionPreview(); } catch { retention = { mode: 'PREVIEW_ONLY', error: 'RETENTION_PREVIEW_FAILED' }; }
  return res.json({ ok: true, job: 'backup-daily', ...backup, storageQuota, retention });
}
