-- Teto diário de IA paga (regra R$ 0): contador persistente de chamadas
-- pagas reservadas por dia (America/Sao_Paulo), somando todos os provedores.
-- Aditiva e idempotente. Sem prompt, resposta ou credencial: só contadores.
-- O padrão seguro (teto 0 = bloqueado) vive na configuração
-- radar_ai_daily_paid_call_cap; esta tabela só conta o uso liberado/bloqueado.
CREATE TABLE IF NOT EXISTS radar_ai_budget_usage (
  usage_day DATE PRIMARY KEY,
  calls BIGINT NOT NULL DEFAULT 0,
  reserved_tokens BIGINT NOT NULL DEFAULT 0,
  blocked_calls BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
