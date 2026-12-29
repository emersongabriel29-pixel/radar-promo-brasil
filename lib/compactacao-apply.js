import { db } from 'lib/radar-db.js';
import { passo0Preview } from 'lib/passo0-preview.js';
import {
  checkApplyGates,
  summarizePreview,
  validateApplyRequest
} from 'lib/compactacao-apply-core.js';

// Apply da compactação (Emerson, 2026-12-29 19:14): executa UM
// comando da allowlist fechada do núcleo por chamada, pela ponte
// existente (lib/radar-db.js -> radar-db-bridge), sem redeploy de
// Edge Function e sem segredo novo/estacionado. Antes do comando,
// reconfirma o Passo 0 e os portões duros (contagens exatas; FKs 0
// provadas no TRUNCATE); divergiu, não executa. Depois, mede de novo
// bytes/linhas. Erro/timeout da ponte volta com a classe do erro e a
// medição posterior tentada — quem chama para naquela tabela e não
// repete sem conferir (o comando pode ter concluído no servidor).
// O erro bruto nunca é exposto.
export async function compactacaoApply(body, { connection = db, previewFn = passo0Preview } = {}) {
  const validation = validateApplyRequest(body);
  if (!validation.ok) return { ok: false, stage: 'VALIDATE', error: validation.error };
  const { stepKey, step } = validation;

  const beforePreview = await previewFn();
  const gates = checkApplyGates(beforePreview, stepKey);
  const before = summarizePreview(beforePreview, step.table);
  if (!gates.ok) {
    return { ok: false, stage: 'GATES', step: stepKey, table: step.table, failures: gates.failures, before };
  }

  const startedAt = new Date().toISOString();
  let executeError = null;
  try {
    await connection.query(step.sql);
  } catch (error) {
    executeError = {
      code: typeof error?.code === 'string' ? error.code : 'COMPACTACAO_EXECUTE_FAILED',
      status: Number.isInteger(error?.status) ? error.status : null
    };
  }
  const finishedAt = new Date().toISOString();

  let after = null;
  let afterError = null;
  try {
    after = summarizePreview(await previewFn(), step.table);
  } catch {
    afterError = 'PASSO0_AFTER_FAILED';
  }

  const countsIdentical = after
    ? JSON.stringify(after.counts) === JSON.stringify(before.counts)
    : null;
  return {
    ok: !executeError && countsIdentical === true,
    stage: executeError ? 'EXECUTE' : 'DONE',
    step: stepKey,
    table: step.table,
    sql: step.sql,
    startedAt,
    finishedAt,
    error: executeError,
    before,
    after,
    afterError,
    countsIdentical,
    targetBytesDelta:
      before.target && after?.target ? after.target.totalBytes - before.target.totalBytes : null,
    note: 'Um comando por chamada, sem CASCADE. Coleta/publicação seguem como estavam; nada religado/enviado.'
  };
}
