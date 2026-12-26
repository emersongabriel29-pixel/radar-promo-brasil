-- Teto diário de IA paga (regra R$ 0): contador persistente de chamadas
-- pagas reservadas por dia (America/Sao_Paulo), somando todos os provedores.
-- Sem prompt, resposta ou credencial: só contadores.
-- O padrão seguro (teto 0 = bloqueado) vive na configuração
-- radar_ai_daily_paid_call_cap.
--
-- Sem tabela nova: o plano Free do Hatchable limita 50 tabelas/projeto e o
-- projeto já tem 68 (deploy de 25/12/2026 foi recusado ao tentar criar a
-- 69ª). O contador reaproveita o ledger existente radar_gemini_usage com
-- purpose AI_BUDGET_RESERVE/AI_BUDGET_BLOCKED (lib/ai-budget-core.js).
-- Esta migration só adiciona um índice de apoio à contagem diária.
CREATE INDEX IF NOT EXISTS idx_radar_gemini_usage_ai_budget
  ON radar_gemini_usage (purpose, created_at);
