import { medicationProductSql } from './product-safety.js';
import { policyClaimGuardSql } from './policy-gate.js';
// Claim/entrega exige, para TODAS as políticas (incl. master_v1),
// (1) oferta APPROVED/PUBLISHED e (2) preço oficial verificado ≤24h
// (offer_price_history OFFICIAL_API com verified_at recente; snapshot
// DAILY_SNAPSHOT com verified_at NULL nunca satisfaz). No modelo automático
// de Emerson (2026-12-26), o status APPROVED é produzido pela aprovação
// automática por ranking dentro do freio (lib/autopilot.js +
// lib/auto-selection.js), sem aprovação humana; o gate de preço oficial
// ≤24h permanece intacto. master_v1 mantém apenas as relaxações não comerciais:
// imagem opcional, classificação REVIEW e validation_status fora de REJECTED.
// Applied to READY and RETRY too, so manual/automatic queues obey the same window.
export const eligiblePublication = `
  EXISTS(SELECT 1 FROM accounts a WHERE a.id=p.account_id AND a.status='ACTIVE')
  AND (
    p.offer_id IS NULL OR g.category_id IS NULL OR g.category_id='cat-gerais'
    OR EXISTS(SELECT 1 FROM offers routed_offer WHERE routed_offer.id=p.offer_id AND routed_offer.account_id=p.account_id AND routed_offer.category_id=g.category_id)
  )
  AND (
    (p.content_type='PROMOTION' AND EXISTS(SELECT 1 FROM offers source_offer
      WHERE source_offer.id=p.offer_id AND source_offer.account_id=p.account_id
        AND source_offer.status IN ('APPROVED','PUBLISHED')))
    OR (p.content_type='MESSAGE' AND (
      EXISTS(SELECT 1 FROM schedules source_schedule WHERE source_schedule.id=p.schedule_id AND source_schedule.account_id=p.account_id AND source_schedule.status IN ('ACTIVE','COMPLETED'))
      OR EXISTS(SELECT 1 FROM offers source_offer WHERE source_offer.id=p.offer_id AND source_offer.account_id=p.account_id
        AND source_offer.status IN ('APPROVED','PUBLISHED')))))
  AND (p.offer_id IS NULL OR EXISTS(SELECT 1 FROM offers verified_offer
    WHERE verified_offer.id=p.offer_id AND verified_offer.account_id=p.account_id
      AND NOT ${medicationProductSql('verified_offer')}
      AND (
        (p.eligibility_policy_version='master_v1'
          AND verified_offer.status IN ('APPROVED','PUBLISHED')
          AND COALESCE(verified_offer.validation_status,'') <> 'REJECTED'
          AND NULLIF(trim(verified_offer.title),'') IS NOT NULL
          AND verified_offer.current_price>0
          AND NULLIF(trim(verified_offer.affiliate_url),'') LIKE 'https://%')
        OR
        (COALESCE(p.eligibility_policy_version,'legacy')<>'master_v1'
          AND verified_offer.status IN ('APPROVED','PUBLISHED')
          AND verified_offer.validation_status IN ('VALIDATED','APPROVED')
          AND COALESCE(verified_offer.classification_status,'') <> 'REVIEW'
          AND verified_offer.current_price>0
          AND NULLIF(trim(verified_offer.affiliate_url),'') LIKE 'https://%'
          AND (NULLIF(trim(verified_offer.image_storage_key),'') IS NOT NULL
            OR NULLIF(trim(verified_offer.image_url),'') LIKE 'https://%')))))
  AND (p.offer_id IS NULL OR EXISTS(SELECT 1 FROM offer_price_history ph
    JOIN offers verified_offer ON verified_offer.id=ph.offer_id AND verified_offer.account_id=ph.account_id
    WHERE ph.account_id=p.account_id AND ph.offer_id=p.offer_id AND ph.source_type='OFFICIAL_API'
      AND ph.verified_at IS NOT NULL AND ph.verified_at>=now()-interval '24 hours' AND ph.verified_at<=now()
      AND ph.price=verified_offer.current_price
      AND ph.original_price IS NOT DISTINCT FROM verified_offer.original_price
      AND ph.verified_at=(SELECT MAX(ph2.verified_at) FROM offer_price_history ph2
        WHERE ph2.account_id=ph.account_id AND ph2.offer_id=ph.offer_id AND ph2.source_type='OFFICIAL_API')))
  AND (
    NOT EXISTS(SELECT 1 FROM queues q WHERE q.account_id=p.account_id AND q.status='ACTIVE')
    OR EXISTS(SELECT 1 FROM queues q LEFT JOIN account_settings s ON s.account_id=q.account_id
      WHERE q.account_id=p.account_id AND q.status='ACTIVE'
        AND (q.category_id IS NULL OR q.category_id=g.category_id)
        AND (q.start_time=q.end_time
          OR (q.start_time<q.end_time AND (now() AT TIME ZONE COALESCE(s.timezone,'America/Sao_Paulo'))::time BETWEEN q.start_time::time AND q.end_time::time)
          OR (q.start_time>q.end_time AND ((now() AT TIME ZONE COALESCE(s.timezone,'America/Sao_Paulo'))::time>=q.start_time::time OR (now() AT TIME ZONE COALESCE(s.timezone,'America/Sao_Paulo'))::time<=q.end_time::time)))
        AND NOT EXISTS(SELECT 1 FROM publications recent WHERE recent.account_id=p.account_id AND recent.group_id=p.group_id
          AND recent.status='PUBLISHED' AND recent.published_at>now()-(COALESCE(q.interval_minutes,1)::text||' minutes')::interval))
  )
`;

// A preselected Telegram batch has already passed the queue interval check once.
// Recheck all safety and time-window rules per item, but do not let the first item
// in that same batch block the remaining items through the per-group cooldown.
const eligiblePublicationForBatch = eligiblePublication.replace(/\s+AND NOT EXISTS\(SELECT 1 FROM publications recent[\s\S]*?recent\.published_at>now\(\)-\(COALESCE\(q\.interval_minutes,1\)::text\|\|' minutes'\)::interval\)/, '');

// Contenção piloto do WhatsApp no claim: fila preexistente fora da lista
// explícita (ou com a etapa fechada) não é claimável, nem pela ponte de
// grupo nem pelo entregador de canal. Padrão fechado/vazio; Telegram e
// demais canais não são afetados. Fronteira 24h inclusiva (≤24h).
export function whatsappPilotClaimSql(alias='g', openParam='$5', idsParam='$6'){
  return `(${alias}.platform<>'WHATSAPP' OR (${openParam}::boolean AND ${alias}.id=ANY(${idsParam}::text[])))`;
}
export function claimStatements(id,accountId,connectionId=null,candidate=null,batch=false,whatsappPilot={},policy=null){
  const token=crypto.randomUUID();
  const pilotOpen=whatsappPilot?.pilotOpen===true;
  const pilotIds=Array.isArray(whatsappPilot?.pilotDestinationIds)?whatsappPilot.pilotDestinationIds.map(String):[];
  return [
    {sql:'SELECT id FROM accounts WHERE id=$1 FOR UPDATE',params:[accountId]},
    {sql:`UPDATE publications p SET status='DISPATCHING',attempts=attempts+1,last_attempt_at=now(),connection_id=${candidate||'$3'},dispatch_token=$4
      FROM promo_groups g WHERE p.id=$1 AND p.account_id=$2 AND p.status IN ('READY','RETRY')
      AND g.id=p.group_id AND g.account_id=p.account_id
      AND ${whatsappPilotClaimSql('g')}
      ${policyClaimGuardSql(policy)}
      AND ${batch?eligiblePublicationForBatch:eligiblePublication} ${candidate?"AND g.platform='WHATSAPP' AND "+candidate+' IS NOT NULL AND $3::text IS NULL':''}
      AND NOT EXISTS(SELECT 1 FROM publications in_flight WHERE in_flight.account_id=p.account_id AND in_flight.group_id=p.group_id AND in_flight.status='DISPATCHING') RETURNING p.id,p.connection_id,p.dispatch_token AS "dispatchToken"`,params:[id,accountId,connectionId,token,pilotOpen,pilotIds]}
  ];
}
export async function claimPublication(db, id, accountId, connectionId=null, options={}) {
  // Hatchable applies a project-wide transaction rate limit. Short bounded backoff
  // lets a queued publication survive brief bursts from concurrent integrations.
  const delays = [1000, 2500, 5000, 8000, 10000];
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await db.transaction(claimStatements(id, accountId, connectionId, null, options?.batch===true, options?.whatsappPilot, options?.policy));
      return result.results[1].rows[0];
    } catch (error) {
      const rateLimited = /rate limit exceeded for db\/transaction/i.test(String(error?.message || ''));
      if (!rateLimited || attempt >= delays.length) throw error;
      await new Promise(resolve => setTimeout(resolve, delays[attempt]));
    }
  }
}
// Call only for claims that this invocation has not attempted to send.
export async function deferUnsentPublications(db,accountId,items){
  if(!items.length)return 0;
  const rows=(await db.query(`UPDATE publications p SET status='RETRY',attempts=GREATEST(attempts-1,0),next_attempt_at=now()+interval '1 minute',dispatch_token=NULL,error_message='Aguardando capacidade; envio ainda não iniciado.'
    FROM jsonb_to_recordset($2::jsonb) AS pending(id text,token text)
    WHERE p.account_id=$1 AND p.id=pending.id AND p.dispatch_token=pending.token AND p.status='DISPATCHING' RETURNING p.id`,[accountId,JSON.stringify(items.map(x=>({id:x.id,token:x.dispatchToken})))])).rows;
  return rows.length;
}
