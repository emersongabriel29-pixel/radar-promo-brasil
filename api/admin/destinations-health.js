import { db } from 'lib/radar-db.js';
import { destinationsHealth } from 'lib/destinations-health.js';
import { createKeyedRateLimiter, enforcePublicRateLimit } from 'lib/security.js';

// Telas Site/App do painel (Fases 1-2, 2026-12-26): somente leitura.
// Auth existente de membro (access='member'), sem segredo na resposta,
// rate-limit por membro/IP (a checagem faz 2 GETs ao site público).
// Nada coleta, publica, envia ou grava.
const limiter = createKeyedRateLimiter({ windowMs: 60_000, max: 30 });

export const access = 'member';
export const methods = ['GET'];

export default async function destinationsHealthRoute(req, res) {
  if (!req.member?.id) return res.status(401).json({ error: 'Não autorizado.' });
  if (!enforcePublicRateLimit(limiter, req, res, String(req.member.id))) return;
  const account = (await db.query(
    'SELECT id FROM accounts WHERE owner_member_id=$1',
    [String(req.member.id)],
  )).rows[0];
  if (!account) return res.status(404).json({ error: 'Conta não encontrada.' });
  res.setHeader('Cache-Control', 'no-store');
  return res.json(await destinationsHealth({ db }));
}
