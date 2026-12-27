// scheduler.now manual registrado (J7, 2026-12-27): toda chamada manual
// passa por aqui para deixar prova de quem pediu, quando, de qual origem
// e com quais tetos do piloto vigentes (2/turno e 2/destino/dia no
// padrão, aplicados na entrega dentro de api/jobs/telegram.js).
// scheduler.now fura a janela de observação do piloto, nunca os tetos.
import { scheduler } from 'hatchable';
import { db } from 'lib/radar-db.js';
import { loadPilotConfig } from './pilot.js';
import { evaluatePolicyGate, recordPolicyDecision } from './policy-gate.js';
import {
  assertSchedulerNowRecord,
  buildSchedulerNowRecord,
  formatSchedulerNowLog,
} from './scheduler-now-core.js';

export async function requestSchedulerNow({ route, origin, accountId, memberId, groupId, offerId, batchId, socialPostId } = {}) {
  const pilot = await loadPilotConfig();
  const record = assertSchedulerNowRecord(buildSchedulerNowRecord({
    route, origin, accountId, memberId, groupId, offerId, batchId, socialPostId, pilot,
  }));
  console.info(formatSchedulerNowLog(record));
  // Registro persistente visível no painel (activity_log). Se a gravação
  // falhar, o log estruturado acima continua sendo a prova e o pedido
  // segue — travar o clique manual por falha de log esconderia o pedido.
  try {
    await db.query(
      "INSERT INTO activity_log(account_id,event_type,title,details,status) VALUES($1,'SCHEDULER_NOW',$2,$3,'INFO')",
      [record.accountId, 'scheduler.now ' + record.route + ' (' + record.origin + ')', JSON.stringify(record)],
    );
  } catch (error) {
    console.error('[scheduler.now] activity_log falhou', JSON.stringify({ origin: record.origin, route: record.route, error: String(error?.code || error?.name || 'ERROR').slice(0, 60) }));
  }
  // Porta única (scheduler): o pedido manual fura a janela de
  // observação, nunca os tetos — quem entrega é o job sob a porta.
  await recordPolicyDecision(db, record.accountId, evaluatePolicyGate({
    entry: route === '/api/jobs/social' ? 'social' : 'scheduler', pilot, delivery: false,
  }), { offerId: record.offerId || undefined, groupId: record.groupId || undefined });
  const job = await scheduler.now(route, { payload: { schedulerNow: record } });
  return { record, jobId: job?.id || null };
}
