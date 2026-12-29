import { compactacaoApply } from 'lib/compactacao-apply.js';

// Apply da compactação do Supabase (Emerson, 2026-12-29 19:14):
// POST admin, um passo da allowlist fechada por chamada
// (snapshots-truncate, items-vacuum-full, publications-vacuum-full,
// offers-vacuum-full), com confirmação exata e flag no núcleo —
// desligada por padrão no código final, ligada só na execução
// autorizada. Portões do Passo 0 reconfirmados dentro da rota antes
// de qualquer comando; sem CASCADE, sem SQL livre, sem redeploy de
// Edge Function/segredo. Nada religado/enviado.
export const access = 'admin';
export const methods = ['POST'];

export default async function handler(req, res) {
  try {
    const result = await compactacaoApply(req.body || {});
    const status = result.ok ? 200 : result.stage === 'VALIDATE' || result.stage === 'GATES' ? 409 : 502;
    return res.status(status).json(result);
  } catch {
    return res.status(500).json({ ok: false, error: 'COMPACTACAO_APPLY_FAILED' });
  }
}
