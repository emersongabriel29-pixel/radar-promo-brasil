import { maintenancePreview } from 'lib/maintenance-preview.js';

// Preview de manutenção somente leitura (frente 2, aprovado por Emerson
// em 2026-12-29, "Faça tudo"): bytes/linhas por tabela, espaço morto
// estimado com método nomeado e candidatos a compactação com ganho em
// faixa. Não executa DDL/VACUUM/TRUNCATE e não tem flag de apply —
// compactar é decisão separada. Mesmo padrão de
// api/admin/media-retention-preview.js.
export const access = 'admin';
export const methods = ['GET'];

export default async function handler(req, res) {
  try {
    return res.json({ ok: true, ...(await maintenancePreview()) });
  } catch {
    return res.status(500).json({ ok: false, error: 'MAINTENANCE_PREVIEW_FAILED' });
  }
}
