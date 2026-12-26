-- Fase C (2026-12-26): remove 7 indices duplicados medidos no schema vivo
-- (200 indices em 68 tabelas). Cada DROP mantem um indice equivalente —
-- inclusive unicidade, onde havia par unico — entao nenhuma garantia de
-- integridade e perdida; so cai o custo de escrita/storage em dobro.
-- Nenhuma tabela e criada (Free: 50 tabelas/projeto, projeto tem 68) e
-- nenhum dado e apagado. Rollback: recriar com os CREATE comentados.
DROP INDEX IF EXISTS idx_accounts_owner;
-- rollback: CREATE INDEX idx_accounts_owner ON accounts(owner_member_id);
-- (accounts_owner_member_id_key, unico, permanece)
DROP INDEX IF EXISTS idx_extension_api_tokens_hash;
-- rollback: CREATE UNIQUE INDEX idx_extension_api_tokens_hash ON extension_api_tokens(token_hash);
-- (extension_api_tokens_token_hash_key, unico, permanece)
DROP INDEX IF EXISTS idx_meli_notifications_work_queue;
-- rollback: CREATE INDEX idx_meli_notifications_work_queue ON meli_notification_events(status, received_at) WHERE status IN ('RECEIVED','FAILED');
-- (idx_meli_notification_events_pending, identico, permanece)
DROP INDEX IF EXISTS idx_offer_price_history_offer_time;
-- rollback: CREATE INDEX idx_offer_price_history_offer_time ON offer_price_history(account_id, offer_id, captured_at DESC);
-- (idx_offer_price_history_offer_captured, identico, permanece)
DROP INDEX IF EXISTS uq_offers_account_id_reporting;
-- rollback: CREATE UNIQUE INDEX uq_offers_account_id_reporting ON offers(account_id, id);
-- (uq_offers_account_id, unico identico, permanece)
DROP INDEX IF EXISTS uq_groups_account_id_reporting;
-- rollback: CREATE UNIQUE INDEX uq_groups_account_id_reporting ON promo_groups(account_id, id);
-- (uq_groups_account_id, unico identico, permanece)
DROP INDEX IF EXISTS idx_radar_gemini_usage_ai_budget;
-- rollback: CREATE INDEX idx_radar_gemini_usage_ai_budget ON radar_gemini_usage(purpose, created_at);
-- (idx_radar_gemini_usage_purpose_created (purpose, created_at DESC) permanece; btree le nos dois sentidos)
