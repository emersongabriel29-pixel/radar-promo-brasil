import { runMediaRetention } from 'lib/media-retention.js';

// Corte de mídia 48h sob demanda (admin): executa um lote da retenção
// sem rodar expiração de ofertas/descoberta junto. Só apaga com
// radar_media_retention_apply=true (ativo desde a aprovação de Emerson
// em 2026-12-27); sem a config, devolve o preview.
export const access = 'admin';
export const methods = ['POST'];

export default async function handler(req, res) {
  try {
    const batch = Number(req.body?.batch) || undefined;
    return res.json({ ok: true, ...(await runMediaRetention({ batch })) });
  } catch {
    return res.status(500).json({ ok: false, error: 'MEDIA_RETENTION_APPLY_FAILED' });
  }
}
