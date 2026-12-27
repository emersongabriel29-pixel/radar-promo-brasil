import { mediaRetentionPreview } from 'lib/media-retention.js';

// Preview de magnitude da retenção de mídia 48h (Emerson, 2026-12-27):
// somente leitura, não apaga nada. O corte só roda com
// radar_media_retention_apply=true após aprovação do número.
export const access = 'admin';
export const methods = ['GET'];

export default async function handler(req, res) {
  try {
    return res.json({ ok: true, ...(await mediaRetentionPreview()) });
  } catch {
    return res.status(500).json({ ok: false, error: 'MEDIA_RETENTION_PREVIEW_FAILED' });
  }
}
