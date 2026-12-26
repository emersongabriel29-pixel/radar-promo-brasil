import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AI_BUDGET_BLOCKED,
  AI_BUDGET_UNAVAILABLE,
  createAiBudget,
  estimateTextTokens,
  isAiBudgetBlocked,
  parseAiCap,
} from '../lib/ai-budget-core.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

// Contador falso com a mesma semântica do SQL de reserva atômica:
// reserva só entra se calls < teto e tokens estimados couberem no teto.
function fakeBudget({ callCap = '', tokenCap = '', failQuery = false } = {}) {
  const state = { calls: 0, reservedTokens: 0, blockedCalls: 0 };
  const logs = [];
  const config = { radar_ai_daily_paid_call_cap: callCap, radar_ai_daily_token_cap: tokenCap };
  const budget = createAiBudget({
    configGet: async key => config[key] ?? '',
    query: async (sql, params) => {
      if (failQuery) throw new Error('db down');
      if (sql.includes('AI_BUDGET_BLOCKED')) { state.blockedCalls++; return { rows: [] }; }
      const [tokens, cap, tokenCapValue] = params;
      if (state.calls < cap && (tokenCapValue === 0 || state.reservedTokens + tokens <= tokenCapValue)) {
        state.calls++;
        state.reservedTokens += tokens;
        return { rows: [{ calls: state.calls, reservedTokens: state.reservedTokens }] };
      }
      return { rows: [] };
    },
    log: { warn: (...args) => logs.push(args.join(' ')) },
  });
  return { budget, state, logs, config };
}

test('parseAiCap: ausente/inválido/negativo vira 0 (bloqueado)', () => {
  for (const value of ['', null, undefined, 'abc', '-5', 0, '0', NaN]) assert.equal(parseAiCap(value), 0);
  assert.equal(parseAiCap('10'), 10);
  assert.equal(parseAiCap('3.9'), 3);
  assert.equal(parseAiCap(7), 7);
});

test('padrão R$ 0: sem teto configurado, chamada paga é bloqueada e registrada', async () => {
  const { budget, state, logs } = fakeBudget();
  await assert.rejects(
    budget.reservePaidAiCall({ provider: 'gemini', purpose: 'teste' }),
    error => error.code === AI_BUDGET_BLOCKED && error.reason === 'cap_not_configured' && error.status === 429,
  );
  assert.equal(state.calls, 0);
  assert.equal(state.blockedCalls, 1);
  assert.match(logs.join('\n'), /ai-budget-blocked/);
  assert.doesNotMatch(logs.join('\n'), /prompt|api.?key|secret/i);
});

test('teto configurado permite até o limite e corta depois', async () => {
  const { budget, state } = fakeBudget({ callCap: '2' });
  const first = await budget.reservePaidAiCall({ provider: 'gemini', purpose: 'a' });
  assert.equal(first.callsToday, 1);
  const second = await budget.reservePaidAiCall({ provider: 'runway', purpose: 'b' });
  assert.equal(second.callsToday, 2);
  await assert.rejects(
    budget.reservePaidAiCall({ provider: 'gemini', purpose: 'c' }),
    error => error.code === AI_BUDGET_BLOCKED && error.reason === 'cap_reached',
  );
  assert.equal(state.calls, 2);
  assert.equal(state.blockedCalls, 1);
});

test('teto de tokens corta mesmo com teto de chamadas livre', async () => {
  const { budget, state } = fakeBudget({ callCap: '100', tokenCap: '1000' });
  await budget.reservePaidAiCall({ provider: 'gemini', purpose: 'a', estimatedTokens: 600 });
  await assert.rejects(
    budget.reservePaidAiCall({ provider: 'gemini', purpose: 'b', estimatedTokens: 600 }),
    error => error.code === AI_BUDGET_BLOCKED && error.reason === 'cap_reached',
  );
  assert.equal(state.calls, 1);
  assert.equal(state.reservedTokens, 600);
});

test('contador indisponível falha fechado (não libera gasto)', async () => {
  const { budget } = fakeBudget({ callCap: '10', failQuery: true });
  await assert.rejects(
    budget.reservePaidAiCall({ provider: 'gemini', purpose: 'a' }),
    error => error.code === AI_BUDGET_UNAVAILABLE && isAiBudgetBlocked(error),
  );
});

test('fallback determinístico: bloqueio não quebra o fluxo principal', async () => {
  const { budget } = fakeBudget();
  // Mesmo padrão de lib/radar-ai.js: IA indisponível -> resultado local seguro.
  async function classifyWithFallback() {
    try {
      await budget.reservePaidAiCall({ provider: 'gemini', purpose: 'radar-offer-classification' });
      return { subcategory: 'IA', aiUsed: true };
    } catch {
      return { subcategory: 'A classificar', tags: [], confidence: 0, needsReview: true, reason: 'ai_unavailable' };
    }
  }
  const result = await classifyWithFallback();
  assert.equal(result.subcategory, 'A classificar');
  assert.equal(result.needsReview, true);
});

test('estimateTextTokens soma entrada, saída e imagens', () => {
  assert.equal(estimateTextTokens({ textChars: 400, maxOutputTokens: 100 }), 200);
  assert.equal(estimateTextTokens({ imageParts: 2 }), 2048);
  assert.equal(estimateTextTokens(), 0);
});

test('contrato: todos os caminhos pagos passam pelo teto', () => {
  const gemini = read('lib/gemini.js');
  assert.match(gemini, /reservePaidAiCall\(\{provider:'gemini'/);
  assert.match(gemini, /status:'BUDGET_BLOCKED'/);
  // Ollama local retorna antes do teto (sem custo de provedor).
  assert.ok(gemini.indexOf("provider==='ollama'") < gemini.indexOf('await reservePaidAiCall'));

  const connectors = read('lib/direct-connectors.js');
  assert.match(connectors, /runwayCall\(method,path,body\)\{if\(String\(method\)\.toUpperCase\(\)==='POST'\)await reservePaidAiCall\(\{provider:'runway'/);
  assert.match(connectors, /geminiVideoCall\(method,path,body\)\{if\(String\(method\)\.toUpperCase\(\)==='POST'\)await reservePaidAiCall\(\{provider:'gemini-video'/);

  assert.match(read('api/ai/image.js'), /reservePaidAiCall\(\{provider:'hatchable-ai',purpose:'image-generation'\}\)/);
  assert.match(read('api/ai/image.js'), /isAiBudgetBlocked\(primaryError\)/);
  assert.match(read('api/ai/studio.js'), /reservePaidAiCall\(\{provider:'hatchable-ai'/);
  assert.match(read('api/ai/video-ia.js'), /reservePaidAiCall\(\{provider:'hatchable-ai'/);
  assert.match(read('api/ai/video-ia.js'), /Roteiro local aplicado/);
  assert.match(read('api/video-studio/voice.js'), /reservePaidAiCall\(\{provider:'openai-tts'/);
  assert.match(read('api/ai/media.js'), /isAiBudgetBlocked\(error\)/);
  // Enriquecimento não marca oferta como falha por teto.
  assert.match(read('api/jobs/ai-enrichment.js'), /ai_budget_blocked/);
});

test('contrato: padrão seguro 0 na config e migration aditiva idempotente', () => {
  const toml = read('hatchable.toml');
  assert.match(toml, /name = "radar_ai_daily_paid_call_cap"[\s\S]*?default = "0"/);
  assert.match(toml, /name = "radar_ai_daily_token_cap"[\s\S]*?default = "0"/);
  assert.match(read('.env.example'), /radar_ai_daily_paid_call_cap=0/);
  const migration = read('migrations/070_ai_budget_cap.sql');
  // Sem tabela nova (limite Free de 50 tabelas/projeto; projeto já tem 68):
  // contador no ledger radar_gemini_usage, migration só cria índice.
  assert.doesNotMatch(migration, /CREATE TABLE/i);
  assert.match(migration, /CREATE INDEX IF NOT EXISTS idx_radar_gemini_usage_ai_budget/);
  assert.doesNotMatch(migration, /DROP|DELETE|TRUNCATE/i);
});
