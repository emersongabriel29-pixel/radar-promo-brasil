import { db } from 'lib/radar-db.js';
import { eligiblePublication } from 'lib/delivery.js';
import { publicationPrioritySql, discoveryPriorityJoin, salesOrderSql } from 'lib/publication-priority.js';
import {recoverRecurrences} from 'lib/recurrences.js';
import {runMonitors} from 'lib/monitoring.js';
import {runRetention} from 'lib/privacy.js';
import {loadWhatsappPilotContainment} from 'lib/whatsapp-containment.js';
export const access='scheduler';
export const methods=['POST'];
export default async function(req,res){
  const recurrence=await recoverRecurrences(),monitoring=await runMonitors(),retention=await runRetention();
  // Shopee and AI enrichment run on their own declared hourly crons.
  const lomadee={ok:true,scheduledSeparately:true};
  const shopee={ok:true,scheduledSeparately:true};
  const lomadeeReconcile={ok:true,scheduledSeparately:true};
  const meliNotifications={ok:true,scheduledSeparately:true};
  const containment=await loadWhatsappPilotContainment();
  const due=(await db.query(`SELECT p.id,p.account_id FROM publications p LEFT JOIN offers o ON o.id=p.offer_id AND o.account_id=p.account_id ${discoveryPriorityJoin('o','d')} JOIN promo_groups g ON g.id=p.group_id AND g.account_id=p.account_id WHERE p.status='SCHEDULED' AND p.scheduled_at<=now() AND g.status='ACTIVE' AND NULLIF(trim(g.external_id),'') IS NOT NULL AND (g.platform<>'WHATSAPP' OR ($1::boolean AND g.id=ANY($2::text[]))) AND ${eligiblePublication} ORDER BY ${salesOrderSql('d')} DESC,${publicationPrioritySql('p','o','d')} DESC,p.scheduled_at,d.commission_rate DESC NULLS LAST,p.id LIMIT 100`,[containment.pilotOpen,containment.pilotDestinationIds])).rows;
  for(const row of due)await db.query("UPDATE publications SET status='READY' WHERE id=$1 AND account_id=$2 AND status='SCHEDULED'",[row.id,row.account_id]);
  const recovered=await db.query("UPDATE publications SET status='WAITING_CONFIRMATION',error_message='Envio interrompido. Confira o destino antes de reenviar.' WHERE status='DISPATCHING' AND last_attempt_at<now()-interval '20 minutes' RETURNING id,account_id");
  const waiting=await db.query("UPDATE publications p SET status='WAITING_CONNECTION',error_message='Informe o ID oficial do grupo para envio automático' FROM promo_groups g WHERE p.group_id=g.id AND p.account_id=g.account_id AND p.status IN ('READY','RETRY') AND NULLIF(trim(g.external_id),'') IS NULL RETURNING p.id,p.account_id");
  await db.query("UPDATE publications p SET status='READY',error_message=NULL FROM promo_groups g WHERE p.group_id=g.id AND p.account_id=g.account_id AND p.status='WAITING_CONNECTION' AND g.status='ACTIVE' AND NULLIF(trim(g.external_id),'') IS NOT NULL AND (g.platform<>'WHATSAPP' OR ($1::boolean AND g.id=ANY($2::text[])))",[containment.pilotOpen,containment.pilotDestinationIds]);
  // Telegram dispatch is intentionally not triggered by the hourly maintenance job.
  await db.query('DELETE FROM marketplace_oauth_states WHERE expires_at<now()');
  return res.json({ready:due.length,recovered:recovered.rows.length,waitingConnection:waiting.rows.length,recurrence,monitoring,retention,meliNotifications,lomadee,shopee,lomadeeReconcile});
}