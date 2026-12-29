import { passo0Preview } from 'lib/passo0-preview.js';

// Passo 0 somente leitura (aprovado por Emerson em 2026-12-29, opção 3
// do Chopper): tamanho do banco, bytes das maiores tabelas, contagens
// exatas das 5 alvo, FKs para affiliate_discovery_snapshots, soma das
// relações e veredito passa/para contra os critérios duros. Não
// executa DDL/TRUNCATE/VACUUM e não tem flag de apply — compactar é
// decisão separada. Mesmo padrão de api/admin/maintenance-preview.js.
export const access = 'admin';
export const methods = ['GET'];

export default async function handler(req, res) {
  try {
    return res.json({ ok: true, ...(await passo0Preview()) });
  } catch {
    return res.status(500).json({ ok: false, error: 'PASSO0_PREVIEW_FAILED' });
  }
}
