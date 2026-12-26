import { config } from 'hatchable';
import { db } from 'lib/radar-db.js';
import {
  AI_BUDGET_BLOCKED,
  AI_BUDGET_UNAVAILABLE,
  AI_CALL_CAP_CONFIG,
  AI_TOKEN_CAP_CONFIG,
  aiBudgetError,
  createAiBudget,
  estimateTextTokens,
  isAiBudgetBlocked,
  parseAiCap,
} from './ai-budget-core.js';

// Sem re-export (`export {...} from`): o transform do runtime Hatchable
// (isolated-vm) rejeita essa sintaxe na escrita do arquivo.
export {
  AI_BUDGET_BLOCKED,
  AI_BUDGET_UNAVAILABLE,
  AI_CALL_CAP_CONFIG,
  AI_TOKEN_CAP_CONFIG,
  aiBudgetError,
  estimateTextTokens,
  isAiBudgetBlocked,
  parseAiCap,
};

const budget = createAiBudget({
  configGet: key => config.get(key),
  query: (sql, params) => db.query(sql, params),
});

export const getAiBudgetCaps = budget.getCaps;
export const reservePaidAiCall = budget.reservePaidAiCall;
