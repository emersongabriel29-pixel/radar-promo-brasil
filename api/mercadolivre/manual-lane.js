import { db } from 'lib/radar-db.js';
import { getOrCreateAccount as getAccount } from 'lib/accounts.js';
import { fingerprint as makeFingerprint } from 'lib/automation.js';
import { classifyProduct } from 'lib/category-classifier.js';
import { formatPromo } from 'lib/promo-message.js';
import { evaluatePolicyGate, recordPolicyDecision } from 'lib/policy-gate.js';
import {
  ML_MANUAL_IMPORTED_BY, ML_MANUAL_SOURCE, MANUAL_AFFILIATE_PRICE_SOURCE,
  MANUAL_PRICE_FRESH_HOURS, normalizeManualLaneBatch,
} from 'lib/mercadolivre-manual-lane.js';

export const access = 'member';
export const methods = ['POST'];

// Lane manual ML: importa meli.la + preço conferido manualmente.
// Não coleta, não publica, não enfileira: oferta nasce/atualiza PENDING e
// só entra no fluxo automático/manual existente pela porta única, com
// preço manual fresco por 48h. Coleta/publicação seguem como estiverem.
export default async function (req, res) {
  if (!req.member) return res.status(401).json({ error: 'Não autorizado.' });
  const correlationId = crypto.randomUUID();
  try {
    const account = await getAccount(req.member);
    const batch = normalizeManualLaneBatch(req.body || {});
    if (!batch.ok) return res.status(400).json({ error: batch.error, rejected: batch.rejected });

    const results = [];
    for (const item of batch.items) {
      const gate = evaluatePolicyGate({
        entry: 'quick-create',
        media: { imageUrl: item.imageUrl || '', imageStorageKey: null },
      });
      if (!gate.allowed) {
        await recordPolicyDecision(db, account.id, gate, {});
        results.push({ affiliateUrl: item.affiliateUrl, status: 'refused', code: gate.code, error: gate.message });
        continue;
      }

      let categoryId = item.categoryId;
      if (categoryId) {
        const ok = (await db.query('SELECT id FROM categories WHERE id=$1 AND account_id=$2', [categoryId, account.id])).rows[0];
        if (!ok) { results.push({ affiliateUrl: item.affiliateUrl, status: 'rejected', errors: ['categoria inválida'] }); continue; }
      }
      const classified = classifyProduct({ title: item.title, sourceCategory: item.sourceCategory });
      if (!categoryId) {
        const matched = (await db.query('SELECT id FROM categories WHERE account_id=$1 AND lower(name)=lower($2) LIMIT 1', [account.id, classified.category])).rows[0];
        const fallback = matched || (await db.query("SELECT id FROM categories WHERE account_id=$1 AND lower(name)=lower('Ofertas gerais') LIMIT 1", [account.id])).rows[0];
        categoryId = fallback?.id || null;
      }
      const categoryName = categoryId
        ? (await db.query('SELECT name FROM categories WHERE id=$1 AND account_id=$2', [categoryId, account.id])).rows[0]?.name || ''
        : '';
      const discount = item.originalPrice > item.currentPrice
        ? Math.round((item.originalPrice - item.currentPrice) * 100 / item.originalPrice) : 0;
      const message = formatPromo({
        title: item.title, source: ML_MANUAL_SOURCE, category: categoryName,
        currentPrice: item.currentPrice, originalPrice: item.originalPrice,
        affiliateUrl: item.affiliateUrl,
      }).message;
      const fingerprint = await makeFingerprint({
        title: item.title, source: ML_MANUAL_SOURCE,
        productUrl: item.productUrl || item.affiliateUrl, affiliateUrl: item.affiliateUrl,
      });

      const existing = (await db.query(
        'SELECT id,status FROM offers WHERE account_id=$1 AND affiliate_url=$2 ORDER BY created_at DESC LIMIT 1',
        [account.id, item.affiliateUrl],
      )).rows[0];

      let offerId;
      let action;
      if (existing) {
        offerId = existing.id;
        action = 'updated';
        await db.query(
          `UPDATE offers SET title=$1,source=$2,original_price=$3,current_price=$4,
             category_id=COALESCE($5,category_id),image_url=COALESCE($6,image_url),
             product_url=COALESCE($7,product_url),discount_percent=$8,message=$9,
             fingerprint=$10,validation_status='APPROVED',imported_by=$11,
             status=CASE WHEN status IN ('ARCHIVED','REJECTED') THEN 'PENDING' ELSE status END,
             classification_reason=concat_ws(' | ',NULLIF(classification_reason,''),'ML_MANUAL_AFFILIATE_PAGE_REVALIDATED'),
             updated_at=now()
           WHERE id=$12 AND account_id=$13`,
          [item.title, ML_MANUAL_SOURCE, item.originalPrice, item.currentPrice, categoryId,
           item.imageUrl, item.productUrl, discount, message, fingerprint,
           ML_MANUAL_IMPORTED_BY, offerId, account.id],
        );
      } else {
        offerId = crypto.randomUUID();
        action = 'created';
        const created = await db.query(
          `INSERT INTO offers(id,account_id,title,source,original_price,current_price,category_id,
             affiliate_url,image_url,product_url,discount_percent,score,status,message,fingerprint,
             validation_status,imported_by,storefront_visible,subcategory,classification_tags,
             classification_confidence,classification_status,classification_reason,source_category)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,50,'PENDING',$12,$13,'APPROVED',$14,false,$15,$16::jsonb,$17,$18,$19,$20)
           ON CONFLICT DO NOTHING RETURNING id`,
          [offerId, account.id, item.title, ML_MANUAL_SOURCE, item.originalPrice, item.currentPrice,
           categoryId, item.affiliateUrl, item.imageUrl, item.productUrl, discount, message,
           fingerprint, ML_MANUAL_IMPORTED_BY, classified.subcategory, JSON.stringify(classified.tags),
           classified.confidence, item.categoryId ? 'MANUAL' : (classified.needsReview ? 'REVIEW' : 'AUTO'),
           'ML_MANUAL_AFFILIATE_PAGE', item.sourceCategory],
        );
        if (!created.rows.length) {
          results.push({ affiliateUrl: item.affiliateUrl, status: 'duplicate' });
          continue;
        }
      }

      await db.query(
        `INSERT INTO offer_price_history(id,account_id,offer_id,price,original_price,source_type,source_reference,verified_at)
         VALUES($1,$2,$3,$4,$5,$6,'MERCADOLIVRE_AFFILIATE_PAGE_MANUAL',now())`,
        [crypto.randomUUID(), account.id, offerId, item.currentPrice, item.originalPrice, MANUAL_AFFILIATE_PRICE_SOURCE],
      );
      await db.query(
        "INSERT INTO activity_log(account_id,event_type,title,details,status) VALUES($1,'ML_MANUAL_LANE_IMPORT','Lane manual ML importada',$2,'SUCCESS')",
        [account.id, `offer=${offerId} action=${action} source=${MANUAL_AFFILIATE_PRICE_SOURCE} freshHours=${MANUAL_PRICE_FRESH_HOURS}`],
      );
      await recordPolicyDecision(db, account.id, gate, { offerId });
      results.push({
        affiliateUrl: item.affiliateUrl, status: action, offerId,
        priceSource: MANUAL_AFFILIATE_PRICE_SOURCE, priceFreshHours: MANUAL_PRICE_FRESH_HOURS,
        queued: false, published: false,
      });
    }

    return res.json({
      ok: true,
      imported: results.filter((r) => ['created', 'updated'].includes(r.status)).length,
      results,
      rejected: batch.rejected,
      note: 'Preço manual da página de afiliados ML, válido por 48h; não é OFFICIAL_API. Nada foi enfileirado ou publicado nesta importação.',
    });
  } catch (error) {
    console.error('mercadolivre/manual-lane', correlationId, error?.code || error?.name || 'ERROR');
    return res.status(500).json({ error: 'Não foi possível importar a lane manual ML.', correlationId });
  }
}
