import { config, storage } from 'hatchable';
import { db } from 'lib/radar-db.js';

// Retenção de mídia 48h (regra de Emerson, 2026-12-27): mídia vinculada a
// oferta expirada/sem revalidação oficial há mais de 48h e mídia gerada
// velha saem do storage na rotina. Mídia de oferta ativa e fresca e
// arquivos do painel (código/estáticos) nunca entram. A rotina roda em
// PREVIEW por padrão: só apaga com a config radar_media_retention_apply
// = true, ligada depois de Emerson aprovar a magnitude do preview.
// social_posts copia image_storage_key da oferta ao nascer: entra nos
// candidatos e na limpeza de referências (2026-12-29: sem isso, os objetos
// apagados em 2026-12-27 deixaram 8 chaves órfãs em 32 posts BLOCKED de
// ofertas arquivadas, e o backup as reportava FILE_UNREADABLE).
export const MEDIA_RETENTION_HOURS = 48;
export const MEDIA_RETENTION_BATCH = 500;

const STALE_OFFER = `COALESCE(
  (SELECT max(ph.verified_at) FROM offer_price_history ph
    WHERE ph.account_id = o.account_id AND ph.offer_id = o.id
      AND ph.source_type = 'OFFICIAL_API' AND ph.verified_at IS NOT NULL),
  o.created_at) <= now() - interval '${MEDIA_RETENTION_HOURS} hours'`;

async function candidateKeys(connection) {
  const offers = await connection.query(
    `SELECT DISTINCT o.image_storage_key AS key FROM offers o
     WHERE o.image_storage_key IS NOT NULL AND o.image_storage_key <> ''
       AND (o.status = 'ARCHIVED' OR (${STALE_OFFER}))
       AND NOT EXISTS (
         SELECT 1 FROM offers a WHERE a.image_storage_key = o.image_storage_key
           AND a.status IN ('PENDING','READY','APPROVED','PUBLISHED','SCHEDULED')
           AND NOT (COALESCE(
             (SELECT max(ph.verified_at) FROM offer_price_history ph
               WHERE ph.account_id = a.account_id AND ph.offer_id = a.id
                 AND ph.source_type = 'OFFICIAL_API' AND ph.verified_at IS NOT NULL),
             a.created_at) <= now() - interval '${MEDIA_RETENTION_HOURS} hours'))`);
  const publications = await connection.query(
    `SELECT DISTINCT p.image_storage_key AS key FROM publications p
     JOIN offers o ON o.id = p.offer_id AND o.account_id = p.account_id
     WHERE p.image_storage_key IS NOT NULL AND p.image_storage_key <> ''
       AND p.status NOT IN ('READY','RETRY','SCHEDULED','DISPATCHING')
       AND (o.status = 'ARCHIVED' OR (${STALE_OFFER}))`);
  // Posts sociais fora da fila viva cuja oferta arquivou/venceu: a chave
  // copiada não pode segurar o objeto nem sobreviver a ele. Post em
  // READY/SCHEDULED/RETRY/PUBLISHING/WAITING_CONFIRMATION nunca entra, e
  // chave ainda usada por oferta ativa/fresca fica protegida (NOT EXISTS).
  const social = await connection.query(
    `SELECT DISTINCT sp.image_storage_key AS key FROM social_posts sp
     JOIN offers o ON o.id = sp.offer_id AND o.account_id = sp.account_id
     WHERE sp.image_storage_key IS NOT NULL AND sp.image_storage_key <> ''
       AND sp.status NOT IN ('READY','SCHEDULED','RETRY','PUBLISHING','WAITING_CONFIRMATION')
       AND (o.status = 'ARCHIVED' OR (${STALE_OFFER}))
       AND NOT EXISTS (
         SELECT 1 FROM offers a WHERE a.image_storage_key = sp.image_storage_key
           AND a.status IN ('PENDING','READY','APPROVED','PUBLISHED','SCHEDULED')
           AND NOT (COALESCE(
             (SELECT max(ph.verified_at) FROM offer_price_history ph
               WHERE ph.account_id = a.account_id AND ph.offer_id = a.id
                 AND ph.source_type = 'OFFICIAL_API' AND ph.verified_at IS NOT NULL),
             a.created_at) <= now() - interval '${MEDIA_RETENTION_HOURS} hours'))`);
  const generated = await connection.query(
    `SELECT DISTINCT storage_key AS key FROM media_generation_jobs
     WHERE storage_key IS NOT NULL AND storage_key <> ''
       AND created_at <= now() - interval '${MEDIA_RETENTION_HOURS} hours'
       AND status NOT IN ('PENDING','PROCESSING')`);
  const groups = {
    offers: offers.rows.map(r => r.key),
    publications: publications.rows.map(r => r.key),
    social: social.rows.map(r => r.key),
    generated: generated.rows.map(r => r.key),
  };
  const all = [...new Set([...groups.offers, ...groups.publications, ...groups.social, ...groups.generated])]
    .filter(k => typeof k === 'string' && k && !k.startsWith('backups/'));
  return { groups, all };
}

async function storageSizes(keys) {
  // Tamanhos via storage.list quando o SDK expõe; sem list, preview só
  // com contagens (bytes null, nunca inventado).
  if (typeof storage.list !== 'function' || !keys.length) return null;
  const wanted = new Set(keys);
  const sizes = new Map();
  try {
    const prefixes = [...new Set(keys.map(k => k.split('/')[0] + '/'))];
    for (const prefix of prefixes) {
    let cursor = null;
    for (let page = 0; page < 50; page++) {
      const result = await storage.list(cursor ? { prefix, cursor } : { prefix });
      const items = result?.items || result?.objects || result?.files || (Array.isArray(result) ? result : []);
      for (const item of items) {
        const key = item.key || item.path || item.name;
        if (key && wanted.has(key)) sizes.set(key, Number(item.size ?? item.bytes ?? 0));
      }
      cursor = result?.cursor || result?.nextCursor || result?.next_cursor || null;
      if (!cursor || !items.length) break;
    }
    }
  } catch { return sizes.size ? sizes : null; }
  return sizes;
}

export async function mediaRetentionPreview({ connection = db } = {}) {
  const { groups, all } = await candidateKeys(connection);
  const sizes = await storageSizes(all);
  return {
    rule: 'midia-48h',
    mode: 'PREVIEW',
    candidates: {
      offers: groups.offers.length,
      publications: groups.publications.length,
      social: groups.social.length,
      generated: groups.generated.length,
      distinctObjects: all.length,
    },
    bytes: sizes ? [...sizes.values()].reduce((a, b) => a + b, 0) : null,
    sizedObjects: sizes ? sizes.size : 0,
  };
}

export async function runMediaRetention({ connection = db, batch = MEDIA_RETENTION_BATCH } = {}) {
  let apply = false;
  try { apply = String(await config.get('radar_media_retention_apply') || '').toLowerCase() === 'true'; } catch {}
  if (!apply) return { ...(await mediaRetentionPreview({ connection })), deleted: 0 };
  if (typeof storage.del !== 'function') {
    return { ...(await mediaRetentionPreview({ connection })), deleted: 0, error: 'STORAGE_DELETE_UNAVAILABLE' };
  }
  const { all } = await candidateKeys(connection);
  const slice = all.slice(0, Math.max(1, Math.min(5000, Number(batch) || MEDIA_RETENTION_BATCH)));
  // Exclusão paralela em ondas + updates em massa: sequencial estourava o
  // timeout da função (12 objetos em ~45s em 2026-12-27). Só limpa as
  // referências das chaves efetivamente apagadas — ou já ausentes no
  // storage (del/head 404): referência órfã de oferta arquivada/vencida
  // cai pra texto, nunca segura o backup como FILE_UNREADABLE. Falha de
  // del com objeto ainda presente mantém a referência para a próxima
  // rodada (não perde o ponteiro de objeto não apagado).
  const isMissing = (error) => Number(error?.status) === 404
    || /not.?found|no such key|nosuchkey|\b404\b/i.test(String(error?.code || '') + ' ' + String(error?.message || ''));
  const deletedKeys = [];
  const missingKeys = [];
  const deadline = Date.now() + 25000;
  for (let i = 0; i < slice.length; i += 50) {
    if (i > 0 && Date.now() > deadline) break;
    const wave = slice.slice(i, i + 50);
    const results = await Promise.allSettled(wave.map(key => storage.del(key)));
    const waveDeleted = wave.filter((_, j) => results[j].status === 'fulfilled');
    const waveMissing = [];
    for (let j = 0; j < wave.length; j++) {
      if (results[j].status === 'fulfilled') continue;
      if (isMissing(results[j].reason)) { waveMissing.push(wave[j]); continue; }
      if (typeof storage.head === 'function') {
        try { await storage.head(wave[j]); }
        catch (error) { if (isMissing(error)) waveMissing.push(wave[j]); }
      }
    }
    const waveCleared = [...waveDeleted, ...waveMissing];
    if (waveCleared.length) {
      await connection.query('UPDATE offers SET image_storage_key=NULL WHERE image_storage_key = ANY($1)', [waveCleared]);
      await connection.query('UPDATE publications SET image_storage_key=NULL WHERE image_storage_key = ANY($1)', [waveCleared]);
      await connection.query('UPDATE social_posts SET image_storage_key=NULL WHERE image_storage_key = ANY($1)', [waveCleared]);
      await connection.query("UPDATE media_generation_jobs SET storage_key='' WHERE storage_key = ANY($1)", [waveCleared]);
      deletedKeys.push(...waveDeleted);
      missingKeys.push(...waveMissing);
    }
  }
  const cleared = deletedKeys.length + missingKeys.length;
  return { rule: 'midia-48h', mode: 'APPLY', deleted: deletedKeys.length, missingObjects: missingKeys.length, clearedKeys: cleared, remaining: all.length - cleared };
}
