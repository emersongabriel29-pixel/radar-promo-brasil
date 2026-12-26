import { db } from 'lib/radar-db.js';

// Histórico de preços próprio do Radar (gratuito, sem API externa).
// Fonte: preços já presentes em `offers`, coletados pelas integrações
// oficiais já conectadas. O snapshot diário NÃO é verificação oficial:
// source_type='DAILY_SNAPSHOT' e verified_at=NULL, para nunca liberar
// publicação que exige OFFICIAL_API recente.

export const SNAPSHOT_SOURCE = 'DAILY_SNAPSHOT';
export const MIN_VERDICT_DAYS = 5;

export function snapshotDay(date = new Date()) {
  // Dia civil em America/Sao_Paulo, formato YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

// Assinatura de variante: só agrupa ofertas com a mesma voltagem e as
// mesmas medidas/capacidades citadas no título. Na dúvida, não agrupa.
export function variantSignature(title) {
  const t = String(title || '').toLowerCase();
  const parts = [];
  const volt = t.match(/\b(110|127|220)\s*v\b/) || t.match(/\b(bivolt)\b/);
  parts.push('v:' + (volt ? volt[1] : '-'));
  const measures = [...t.matchAll(/(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|litros?|servi[cç]os?|btus?|polegadas?|pol|cm|mm|gb|tb|mah|w)\b/g)]
    .map((m) => m[1].replace(',', '.') + m[2].replace('ç', 'c').replace(/s$/, ''))
    .sort();
  parts.push('m:' + [...new Set(measures)].join(','));
  return parts.join('|');
}

export function normalizeTitle(title) {
  return String(title || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Uma observação por oferta aprovada/publicada por dia. Idempotente:
// reexecutar no mesmo dia não duplica (NOT EXISTS + índice único parcial
// da migration 069 como trava final).
export async function runDailyPriceSnapshot() {
  const day = snapshotDay();
  const reference = 'RADAR_DAILY:' + day;
  const eligible = (await db.query(
    "SELECT count(*)::int AS n FROM offers WHERE status IN ('APPROVED','PUBLISHED') AND current_price > 0",
  )).rows[0].n;
  const inserted = await db.query(
    `INSERT INTO offer_price_history(id, account_id, offer_id, price, original_price, source_type, source_reference, verified_at)
     SELECT gen_random_uuid()::text, o.account_id, o.id, o.current_price,
            CASE WHEN o.original_price > o.current_price THEN o.original_price ELSE NULL END,
            $1, $2, NULL
     FROM offers o
     WHERE o.status IN ('APPROVED','PUBLISHED') AND o.current_price > 0
       AND NOT EXISTS (
         SELECT 1 FROM offer_price_history h
         WHERE h.account_id = o.account_id AND h.offer_id = o.id
           AND h.source_type = $1 AND h.source_reference = $2)
     RETURNING id`,
    [SNAPSHOT_SOURCE, reference],
  );
  // Atualiza os agregados da oferta a partir do histórico confiável
  // (oficial + snapshot diário; observações UNVERIFIED ficam fora).
  await db.query(
    `UPDATE offers o SET
       price_first_seen = COALESCE(o.price_first_seen, s.first_price),
       price_lowest = s.lowest, price_highest = s.highest,
       price_average = s.average, price_history_count = s.n
     FROM (
       SELECT account_id, offer_id, min(price) AS lowest, max(price) AS highest,
              round(avg(price)) AS average, count(*)::int AS n,
              (array_agg(price ORDER BY captured_at ASC))[1] AS first_price
       FROM offer_price_history
       WHERE source_type IN ('OFFICIAL_API', $1)
       GROUP BY account_id, offer_id
     ) s
     WHERE s.account_id = o.account_id AND s.offer_id = o.id
       AND o.status IN ('APPROVED','PUBLISHED')`,
    [SNAPSHOT_SOURCE],
  );
  return { day, eligible, inserted: inserted.rows.length, alreadyRecorded: eligible - inserted.rows.length };
}

function statsRow(row) {
  if (!row || !row.n) return { count: 0, days: 0, lowest: null, highest: null, average: null };
  return {
    count: row.n, days: row.days,
    lowest: row.lowest, highest: row.highest, average: row.average,
  };
}

export function verdictFor(currentPrice, stats90) {
  if (!currentPrice || !stats90 || stats90.days < MIN_VERDICT_DAYS || !stats90.average) {
    return {
      verdict: 'sem_dados_suficientes',
      basis: `Veredito exige pelo menos ${MIN_VERDICT_DAYS} dias de histórico próprio; há ${stats90?.days || 0}.`,
    };
  }
  const ratio = currentPrice / stats90.average;
  let verdict = 'na_media';
  if (currentPrice <= stats90.lowest && ratio <= 0.95) verdict = 'otimo';
  else if (ratio <= 0.95) verdict = 'bom';
  else if (ratio > 1.05) verdict = 'acima_da_media';
  return {
    verdict,
    basis: 'Preço atual comparado à média e ao menor preço dos últimos 90 dias do histórico próprio do Radar.',
  };
}

// Histórico e veredito de uma oferta, agrupando o mesmo produto entre
// lojas somente por canonical_offer_id/fingerprint idênticos. Ofertas com
// título normalizado idêntico e mesma assinatura de variante são listadas
// como relacionadas, sem misturar os históricos.
export async function priceHistorySummary(accountId, offerId) {
  const offer = (await db.query(
    'SELECT id, title, source, status, current_price, original_price, fingerprint, canonical_offer_id FROM offers WHERE id=$1 AND account_id=$2 LIMIT 1',
    [offerId, accountId],
  )).rows[0];
  if (!offer) return null;

  const group = (await db.query(
    `SELECT id, title, source, status, current_price FROM offers
     WHERE account_id=$1 AND status IN ('APPROVED','PUBLISHED')
       AND (id=$2
         OR ($3::text IS NOT NULL AND canonical_offer_id=$3)
         OR (canonical_offer_id IS NOT NULL AND canonical_offer_id=$2)
         OR ($4::text IS NOT NULL AND fingerprint=$4))`,
    [accountId, offer.id, offer.canonical_offer_id, offer.fingerprint],
  )).rows;
  const groupIds = group.map((o) => o.id);
  const inList = groupIds.map((_, i) => '$' + (i + 2)).join(',');

  const windowStats = async (days) => statsRow((await db.query(
    `SELECT count(*)::int AS n,
            count(DISTINCT (captured_at AT TIME ZONE 'America/Sao_Paulo')::date)::int AS days,
            min(price) AS lowest, max(price) AS highest, round(avg(price)) AS average
     FROM offer_price_history
     WHERE account_id=$1 AND offer_id IN (${inList})
       AND source_type IN ('OFFICIAL_API', $${groupIds.length + 2})
       AND captured_at >= now() - ($${groupIds.length + 3}::int * interval '1 day')`,
    [accountId, ...groupIds, SNAPSHOT_SOURCE, days],
  )).rows[0]);

  const [last30, last90, allTime] = [
    await windowStats(30), await windowStats(90), await windowStats(36500),
  ];
  const daily = (await db.query(
    `SELECT (captured_at AT TIME ZONE 'America/Sao_Paulo')::date AS day,
            min(price) AS lowest_price, count(*)::int AS observations
     FROM offer_price_history
     WHERE account_id=$1 AND offer_id IN (${inList})
       AND source_type IN ('OFFICIAL_API', $${groupIds.length + 2})
       AND captured_at >= now() - interval '90 days'
     GROUP BY 1 ORDER BY 1 ASC`,
    [accountId, ...groupIds, SNAPSHOT_SOURCE],
  )).rows;

  const signature = variantSignature(offer.title);
  const normalized = normalizeTitle(offer.title);
  const candidates = (await db.query(
    `SELECT id, title, source, current_price FROM offers
     WHERE account_id=$1 AND status IN ('APPROVED','PUBLISHED') AND id NOT IN (${inList})
     ORDER BY updated_at DESC LIMIT 500`,
    [accountId, ...groupIds],
  )).rows;
  const related = candidates
    .filter((o) => normalizeTitle(o.title) === normalized && variantSignature(o.title) === signature)
    .map((o) => ({ offerId: o.id, title: o.title, source: o.source, currentPrice: o.current_price }));

  return {
    offerId: offer.id,
    title: offer.title,
    source: offer.source,
    currentPrice: offer.current_price,
    originalPrice: offer.original_price,
    group: group.map((o) => ({ offerId: o.id, source: o.source, currentPrice: o.current_price })),
    relatedOffers: related,
    last30Days: last30,
    last90Days: last90,
    allTime,
    dailyLowest90Days: daily,
    ...verdictFor(offer.current_price, last90),
    note: 'Histórico próprio do Radar a partir dos preços já coletados; sem custo de API externa. Snapshot diário não é verificação oficial de preço.',
  };
}

