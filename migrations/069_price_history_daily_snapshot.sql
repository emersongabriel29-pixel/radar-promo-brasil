-- Histórico de preços próprio do Radar: trava de idempotência do snapshot
-- diário (uma observação por oferta por dia) e índice de consulta por data.
-- Somente índices; nenhum dado é apagado ou alterado.
CREATE UNIQUE INDEX IF NOT EXISTS idx_offer_price_history_daily_snapshot
  ON offer_price_history (account_id, offer_id, source_reference)
  WHERE source_type = 'DAILY_SNAPSHOT';

CREATE INDEX IF NOT EXISTS idx_offer_price_history_offer_captured
  ON offer_price_history (account_id, offer_id, captured_at DESC);
