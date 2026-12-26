// Teto e anti-repetição da coleta Shopee (Frente A, 2026-12-26).
//
// Bloqueio da auditoria: a coleta Shopee importava sem teto configurável por
// rodada e o fingerprint incluía o dia — o mesmo produto voltava como oferta
// nova e repostava no dia seguinte (só o AliExpress tinha anti-repetição).
//
// Correção: fingerprint Shopee estável entre dias (lib/automation.js,
// opção stableAcrossDays) + teto configurável por rodada aqui. Candidato
// acima do teto NÃO é descartado (Regra Master: quota controla ritmo, não
// elegibilidade): fica DISCOVERED no inventário e entra na próxima rodada.
// Produto já conhecido não vira oferta nova: o job revalida o preço oficial
// na oferta existente (offer_price_history OFFICIAL_API), sem quebrar o gate
// de preço oficial ≤24h nem criar publicação duplicada.

export const SHOPEE_MAX_PER_ROUND_CONFIG = 'radar_shopee_max_per_round';

export const DEFAULT_SHOPEE_IMPORT = Object.freeze({
  // Mesmo tamanho do lote de processamento anterior (LIMIT 10), agora
  // configurável; descoberta bruta continua paginada por keyword.
  maxPerRound: 10,
});

const clampInt = (value, fallback, min, max) => {
  const n = Math.floor(Number(String(value ?? '').trim().replace(',', '.')));
  if (!Number.isFinite(n) || n < min) return fallback;
  return Math.min(max, n);
};

export function parseShopeeImportConfig(raw = {}) {
  return {
    maxPerRound: clampInt(raw.maxPerRound, DEFAULT_SHOPEE_IMPORT.maxPerRound, 1, 100),
  };
}

// Plano da rodada: deduplica o mesmo produto dentro da rodada (fingerprint
// estável) e aplica o teto preservando a ordem de ranking recebida.
// `deferred` volta para a próxima rodada; nada é descartado por quota.
export function planShopeeImport(candidates = [], config = DEFAULT_SHOPEE_IMPORT) {
  const { maxPerRound } = parseShopeeImportConfig(config);
  const seen = new Set();
  const unique = [];
  let duplicatesInRound = 0;
  for (const candidate of candidates) {
    const key = candidate.fp || candidate.fingerprint || candidate.id || candidate.discoveryExternalId;
    if (key && seen.has(key)) { duplicatesInRound++; continue; }
    if (key) seen.add(key);
    unique.push(candidate);
  }
  return {
    accepted: unique.slice(0, maxPerRound),
    deferred: unique.slice(maxPerRound),
    duplicatesInRound,
    maxPerRound,
  };
}
