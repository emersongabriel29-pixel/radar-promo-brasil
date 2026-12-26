import { config, db } from 'hatchable';
import { createAiBudget } from './ai-budget-core.js';

export {
  AI_BUDGET_BLOCKED,
  AI_BUDGET_UNAVAILABLE,
  AI_CALL_CAP_CONFIG,
  AI_TOKEN_CAP_CONFIG,
  aiBudgetError,
  estimateTextTokens,
  isAiBudgetBlocked,
  parseAiCap,
} from './ai-budget-core.js';

const budget = createAiBudget({
  configGet: key => config.get(key),
  query: (sql, params) => db.query(sql, params),
});

export const getAiBudgetCaps = budget.getCaps;
export const reservePaidAiCall = budget.reservePaidAiCall;
