-- Fila de publicações: timeout, freio e alerta (Emerson, 2026-12-25).
-- Só índices (sem tabela nova: plano Free limita 50 tabelas, projeto tem 68).
-- - claim: janela de candidatos ordenada por prioridade/idade só nas linhas
--   READY/RETRY da conta (a consulta antiga ordenava a fila inteira e morreu
--   com SQLSTATE 57014 no estágio candidates).
-- - oldest: idade do elegível mais antigo para o watchdog.
-- - offer_group: deduplicação oferta+destino do produtor sem varrer a tabela.
-- - published_confirmed: última entrega confirmada da conta.
CREATE INDEX IF NOT EXISTS idx_publications_queue_claim
  ON publications(account_id, priority DESC, created_at)
  WHERE status IN ('READY','RETRY');

CREATE INDEX IF NOT EXISTS idx_publications_queue_oldest
  ON publications(account_id, created_at)
  WHERE status IN ('READY','RETRY');

CREATE INDEX IF NOT EXISTS idx_publications_offer_group
  ON publications(account_id, offer_id, group_id)
  WHERE offer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_publications_account_published_confirmed
  ON publications(account_id, published_at DESC)
  WHERE status = 'PUBLISHED' AND published_at IS NOT NULL;
