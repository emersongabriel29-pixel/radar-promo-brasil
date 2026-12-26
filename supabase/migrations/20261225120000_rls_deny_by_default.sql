-- =====================================================================
-- RLS deny-by-default — Radar Promo Brasil (Fase 1, Frente C, 2026-12-25)
-- STATUS: APLICADO em 2026-12-26 no projeto Supabase
-- runnmpzkomcdawwzuift (Radar Promo Brasil, sa-east-1), executado
-- manualmente no SQL editor do painel apos reativacao do projeto
-- (pausado desde 2026-12-19/20). Evidencias medidas apos a execucao:
-- RLS ligado em 68/68 tabelas public; 0 tabelas public/private sem
-- RLS; 0 policies; grants de anon/authenticated restantes apenas nos
-- schemas internos realtime (8) e storage (32), nenhum em
-- public/private. Contagens na mesma sessao: offers 11689,
-- publications 16640, offer_price_history 11734, categories 22,
-- accounts 2; offers max updated_at 2026-12-03.
-- Nenhum deploy executa este arquivo automaticamente: nao ha config.toml,
-- workflow de CI nem passo de deploy que rode supabase/migrations
-- (verificado em 2026-12-25). Pre-condicoes originais de
-- docs/SEGURANCA-FASE1-2026-12-25.md:
--   1. decisao explicita de banco principal (nunca ligar
--      supabase_db_enabled antes do roteamento completo: split-brain);
--   2. reconciliacao de tabelas/contagens Hatchable x Supabase;
--   3. confirmar que a conexao da bridge (SUPABASE_DB_URL, server-side)
--      usa papel com BYPASSRLS ou dono das tabelas — sem isso, habilitar
--      RLS sem policies bloqueia tambem a bridge;
--   4. backup dos dois lados e teste em branch/transacao com rollback.
--
-- Desenho: isolamento hoje e 100% na aplicacao (account_id). Nao existe
-- vinculo auth.uid() (Supabase Auth) <-> accounts.owner_member_id
-- (id de membro da Hatchable), portanto NAO ha policy authenticated
-- correta para criar agora. A segunda linha de defesa correta e negar
-- tudo via Data API: RLS habilitado + nenhuma policy permissiva +
-- grants revogados de anon/authenticated. O acesso legitimo continua
-- server-side (bridge com assinatura HMAC e/ou service_role), que
-- bypassa RLS por desenho do Supabase. A chave service_role NUNCA pode
-- ir para painel, app, extensao ou qualquer client.
-- Sem FORCE ROW LEVEL SECURITY de proposito: o dono das tabelas
-- (conexao server-side) nao deve ser bloqueado por esta migracao.
-- =====================================================================

-- 1) Habilita RLS em todas as tabelas de public e private (idempotente;
--    cobre tabelas atuais e dispensa enumerar nomes que podem divergir
--    entre o replay de migrations e o banco real).
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT schemaname, tablename
    FROM pg_tables
    WHERE schemaname IN ('public', 'private')
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', t.schemaname, t.tablename);
  END LOOP;
END $$;

-- 2) Revoga grants de anon/authenticated (se os papeis existirem) em
--    tabelas, sequencias e funcoes de public/private. Sem grants e sem
--    policies, a Data API (PostgREST) nao le nem escreve nada.
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA private FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA private FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM %I', r);
      EXECUTE format('REVOKE ALL ON SCHEMA private FROM %I', r);
    END IF;
  END LOOP;
END $$;

-- 3) Tabelas futuras nascem negadas: default privileges sem grants para
--    anon/authenticated (vale para objetos criados pelo papel que
--    executar esta migracao; repetir se outro papel criar tabelas).
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', r);
    END IF;
  END LOOP;
END $$;

-- Nenhuma CREATE POLICY permissiva e criada de proposito (deny-by-default).
-- Modelo futuro, SOMENTE apos existir mapeamento auth.uid() -> accounts:
--   CREATE POLICY offers_owner_select ON public.offers
--     FOR SELECT TO authenticated
--     USING (account_id IN (
--       SELECT id FROM public.accounts WHERE owner_member_id = auth.uid()::text
--     ));
-- (owner_member_id hoje guarda id da Hatchable, nao uid do Supabase Auth;
--  criar essa policy agora negaria ou, pior, casaria com o tenant errado.)

-- Verificacao pos-aplicacao (manual, somente leitura):
--   SELECT schemaname, tablename, rowsecurity FROM pg_tables
--    WHERE schemaname IN ('public','private') AND NOT rowsecurity;
--   SELECT * FROM pg_policies WHERE schemaname IN ('public','private');
--   SELECT grantee, table_schema, table_name, privilege_type
--     FROM information_schema.role_table_grants
--    WHERE grantee IN ('anon','authenticated');
-- Esperado: primeira e terceira consultas vazias; segunda vazia ate
-- existirem policies tenant-aware desenhadas e testadas.
