-- =====================================================================
-- Corte Radar -> Supabase: 6 tabelas faltantes (Frente C, 2026-12-26;
-- revisado na Frente D, 2026-12-26: FK offers->monitors NOT VALID, ver abaixo)
-- STATUS: PREPARADO, NAO EXECUTADO. A bridge nao executa DDL: este arquivo
-- e colado manualmente no SQL Editor do painel Supabase (projeto Radar),
-- como passo 1 do pacote de corte, ANTES do dry-run do migrador
-- (api/admin/supabase-migration.js, action=dry-run) e da copia das 68
-- tabelas na ordem de MIGRATION_TABLE_ORDER. Depois da copia: action=
-- sequences (ajusta as 6 sequences BIGSERIAL, incl.
-- meli_notification_events_id_seq), VALIDATE da FK abaixo e dry-run final
-- com checksum. Nada aqui apaga dado; expurgo por cota e decisao separada.
--
-- Faltam no Supabase (62 tabelas public) vs Hatchable (68):
--   media_generation_jobs, meli_notification_dispatch_state,
--   meli_notification_events, message_templates,
--   messaging_compliance_events, monitors.
-- DDL reconstruido do schema vivo do Hatchable (copia externa de
-- 2026-12-26T21:28Z, schema.json: colunas/tipos/defaults/indices) +
-- migrations do repo (PK, CHECKs, FKs, indices parciais/de expressao,
-- que o schema.json nao carrega):
--   monitors .................... 005 + 007 (account_id FK) + 008
--                                 (NOT NULL, fk composta p/ categories,
--                                 idx account/status) + 020
--                                 (source_authorized/affiliate_url/
--                                 last_error, uq tenant) + 040
--                                 (external_source_id + idx parcial)
--   media_generation_jobs ....... 012 + 018 (uq account/id)
--   messaging_compliance_events . 016
--   meli_notification_events .... 022/026 + 024/028 (processing_attempts,
--                                 resource_snapshot); idx duplicado
--                                 idx_meli_notifications_work_queue
--                                 removido na 072, NAO recriado aqui
--   meli_notification_dispatch_state 025/029
--   message_templates ........... 043 (uq por lower(name): o schema.json
--                                 lista so account_id porque nao guarda
--                                 a expressao; vale a migration)
-- Idempotente: CREATE TABLE/INDEX IF NOT EXISTS + FK de offers em bloco
-- guardado. RLS habilitado e NENHUMA policy (deny-by-default, mesmo
-- desenho de 20261225120000_rls_deny_by_default.sql) + REVOKE de
-- anon/authenticated se os papeis existirem.
-- Pre-condicoes: public.accounts e public.categories ja existem no
-- Supabase (FKs abaixo) e categories tem UNIQUE(account_id,id)
-- (uq_categories_account_id, migration 008) — confirmar antes, senao a
-- FK composta de monitors falha. Dados NAO sao copiados aqui: linhas
-- no Hatchable em 2026-12-26 21:28Z = media 0, dispatch_state 1,
-- meli_events 6, templates 0, compliance 0, monitors 2 (copiar no
-- corte, com a sequencia meli_notification_events_id_seq ajustada).
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.monitors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'WHATSAPP_GROUP',
  source_url TEXT NOT NULL DEFAULT '',
  category_id TEXT,
  mode TEXT NOT NULL DEFAULT 'SMART',
  status TEXT NOT NULL DEFAULT 'PAUSED',
  captured_count INTEGER NOT NULL DEFAULT 0,
  last_run_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  account_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  source_authorized BOOLEAN NOT NULL DEFAULT false,
  affiliate_url TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  external_source_id TEXT,
  CONSTRAINT fk_monitors_account_category
    FOREIGN KEY (account_id, category_id)
    REFERENCES public.categories(account_id, id)
);
CREATE INDEX IF NOT EXISTS idx_monitors_status ON public.monitors(status);
CREATE INDEX IF NOT EXISTS idx_monitors_account_status ON public.monitors(account_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_monitors_tenant_id ON public.monitors(account_id, id);
CREATE INDEX IF NOT EXISTS idx_monitors_whatsapp_clone_source
  ON public.monitors(account_id, external_source_id)
  WHERE source_type = 'WHATSAPP_GROUP' AND external_source_id IS NOT NULL;

-- FK de entrada: sem monitors, esta FK nao pode existir no Supabase
-- (migration 020). Guardada: so cria se offers.source_monitor_id
-- existir e a constraint ainda nao existir.
-- NOT VALID de proposito (revisao Frente D): offers JA tem dados no
-- destino (copia de 2026-12-03) e monitors nasce vazia aqui; validar na
-- criacao falharia para qualquer offer com source_monitor_id preenchido.
-- A FK passa a valer para escritas novas ja; a validacao das linhas
-- existentes roda DEPOIS que o migrador copiar monitors (ordem 4, antes
-- de offers na ordem 5), com o comando no fim deste arquivo.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'offers'
               AND column_name = 'source_monitor_id') THEN
    ALTER TABLE public.offers ADD CONSTRAINT fk_offer_tenant_monitor
      FOREIGN KEY (account_id, source_monitor_id)
      REFERENCES public.monitors(account_id, id) NOT VALID;
  END IF;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.media_generation_jobs (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('IMAGE','VIDEO')),
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  style TEXT NOT NULL DEFAULT '',
  ratio TEXT NOT NULL DEFAULT '1:1',
  duration_seconds INTEGER NOT NULL DEFAULT 5 CHECK (duration_seconds IN (5,10)),
  provider TEXT NOT NULL DEFAULT '',
  external_task_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','PROCESSING','COMPLETED','FALLBACK_COMPLETED','FAILED')),
  storage_key TEXT NOT NULL DEFAULT '',
  output_url TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 40),
  render_token TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_media_jobs_account_time
  ON public.media_generation_jobs(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_jobs_status
  ON public.media_generation_jobs(status, updated_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_media_jobs_account_id
  ON public.media_generation_jobs(account_id, id);

CREATE TABLE IF NOT EXISTS public.messaging_compliance_events (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('INSTAGRAM','MESSENGER','WHATSAPP')),
  event_type TEXT NOT NULL
    CHECK (event_type IN ('INTERACTION','OPT_IN','SEND_ATTEMPT','SENT','BLOCKED')),
  contact_hash TEXT NOT NULL DEFAULT '',
  promotional BOOLEAN NOT NULL DEFAULT false,
  consent_recorded BOOLEAN NOT NULL DEFAULT false,
  last_interaction_at TIMESTAMPTZ,
  decision TEXT NOT NULL DEFAULT 'NOT_APPLICABLE'
    CHECK (decision IN ('ALLOWED','BLOCKED','NOT_APPLICABLE')),
  reason TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_messaging_compliance_account_time
  ON public.messaging_compliance_events(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messaging_compliance_decision
  ON public.messaging_compliance_events(account_id, decision, created_at DESC);

CREATE TABLE IF NOT EXISTS public.meli_notification_events (
  id BIGSERIAL PRIMARY KEY,
  notification_key TEXT NOT NULL UNIQUE,
  account_id TEXT REFERENCES public.accounts(id) ON DELETE SET NULL,
  external_user_id TEXT NOT NULL,
  application_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  resource TEXT NOT NULL,
  actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  attempts INTEGER NOT NULL DEFAULT 1,
  sent_at TIMESTAMPTZ,
  provider_received_at TIMESTAMPTZ,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'RECEIVED',
  last_error TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processing_attempts INTEGER NOT NULL DEFAULT 0,
  resource_snapshot JSONB
);
CREATE INDEX IF NOT EXISTS idx_meli_notification_events_pending
  ON public.meli_notification_events(status, received_at)
  WHERE status IN ('RECEIVED', 'FAILED');
CREATE INDEX IF NOT EXISTS idx_meli_notification_events_account_topic
  ON public.meli_notification_events(account_id, topic, received_at DESC);

CREATE TABLE IF NOT EXISTS public.meli_notification_dispatch_state (
  id TEXT PRIMARY KEY,
  last_scheduled_at TIMESTAMPTZ NOT NULL DEFAULT 'epoch'::timestamptz
);

CREATE TABLE IF NOT EXISTS public.message_templates (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_message_templates_name CHECK (length(trim(name)) BETWEEN 1 AND 80),
  CONSTRAINT chk_message_templates_body CHECK (length(trim(body)) BETWEEN 1 AND 3000)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_message_templates_account_name
  ON public.message_templates(account_id, lower(name));
CREATE INDEX IF NOT EXISTS idx_message_templates_account_active
  ON public.message_templates(account_id, is_active, updated_at DESC);

-- RLS deny-by-default nas 6 (nenhuma policy, de proposito).
ALTER TABLE public.monitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_generation_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messaging_compliance_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meli_notification_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meli_notification_dispatch_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_templates ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON public.monitors, public.media_generation_jobs, '
        || 'public.messaging_compliance_events, public.meli_notification_events, '
        || 'public.meli_notification_dispatch_state, public.message_templates FROM %I', r);
    END IF;
  END LOOP;
END $$;

-- Verificacao pos-aplicacao (manual, somente leitura):
--   SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname='public'
--     AND tablename IN ('monitors','media_generation_jobs',
--       'messaging_compliance_events','meli_notification_events',
--       'meli_notification_dispatch_state','message_templates');
--   SELECT * FROM pg_policies WHERE schemaname='public' AND tablename IN (...);
-- Esperado: rowsecurity=true nas 6; nenhuma policy.
--
-- Pos-carga (depois que o migrador copiar monitors e offers, nesta ordem
-- de comandos no SQL Editor; se VALIDATE falhar, ha offer apontando para
-- monitor inexistente na fonte — investigar, nao apagar):
--   ALTER TABLE public.offers VALIDATE CONSTRAINT fk_offer_tenant_monitor;
--   SELECT conname, convalidated FROM pg_constraint
--     WHERE conname = 'fk_offer_tenant_monitor';  -- esperado: true
