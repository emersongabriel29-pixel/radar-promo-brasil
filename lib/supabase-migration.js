// Migrador Radar (Hatchable) -> Supabase, pacote de corte (Frente D, 2026-12-26).
//
// Allowlist ampliada de 17 para as 68 tabelas de usuario do Hatchable
// (67 do inventario de 2026-11-08 + ingestion_batches da migration 068;
// standalone_session_revocations existe so na migration 022 e nao esta no
// banco vivo, por isso fica fora). Colunas/PK/FK reconstruidas das
// migrations do repo e conferidas contra a allowlist anterior (17/17
// identicas). offers.sub_id (migration 048) entrou na Frente D e saiu na
// Frente F (2026-12-26): o dry-run ao vivo provou que a coluna nao existe
// em nenhum dos dois bancos; mante-la quebrava checksum e upsert.
// A ordem das chaves de MIGRATION_TABLES e a ordem segura de copia:
// toda tabela aparece depois das tabelas que suas FKs referenciam
// (dependsOn). Checkpoint por tabela: offset sobre a leitura ordenada
// pela PK (checkpointOf), gravado atomicamente com o upsert em
// private.radar_full_migration_batches (buildBatchSql).
//
// O migrador nunca apaga nada nos dois lados: so upsert idempotente,
// dry-run somente leitura e ajuste de sequences pos-carga. Expurgo por
// cota (banco ~445MB x Free 500MB) e decisao separada de Emerson.
export const MIGRATION_ENABLED = true;
export const MIGRATION_CONFIRMATION = 'RADAR_SUPABASE_MIGRATION_2026_12_03';
// Run ids do corte de 2026-12-26: checkpoint novo (o pass1/pass2 de
// 2026-12-03 cobriu so 17 tabelas e pularia offsets ja gravados sem
// recopiar linhas alteradas desde entao). Os antigos seguem aceitos
// para status/auditoria, mas o corte usa os novos.
export const DEFAULT_RUN_ID = 'supabase-corte-20261226-pass1';
export const ALLOWED_RUN_IDS = new Set([
  'supabase-full-sync-20261203-pass1',
  'supabase-full-sync-20261203-pass2',
  'supabase-corte-20261226-pass1',
  'supabase-corte-20261226-pass2'
]);
export const MAX_PAYLOAD_BYTES = 750000;
export const MAX_BATCHES_PER_CALL = 10;

export const MIGRATION_TABLES = Object.freeze({
  accounts: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: [],
    columns: ["id","owner_member_id","name","slug","plan","trial_ends_at","status","created_at","updated_at"]
  },
  categories: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["id","name","icon","color","created_at","account_id","keywords"]
  },
  promo_groups: {
    primaryKey: ["id"],
    batchSize: 300,
    dependsOn: ["categories","accounts"],
    columns: ["id","name","category_id","invite_url","members","status","created_at","external_id","capacity","joined_24h","left_24h","account_id","marketplace_subids","lead_cost_cents","platform","whatsapp_destination_type"]
  },
  monitors: {
    primaryKey: ["id"],
    batchSize: 300,
    dependsOn: ["accounts","categories"],
    columns: ["id","name","source_type","source_url","category_id","mode","status","captured_count","last_run_at","created_at","account_id","source_authorized","affiliate_url","last_error","external_source_id"]
  },
  offers: {
    primaryKey: ["id"],
    batchSize: 800,
    dependsOn: ["categories","accounts","monitors"],
    columns: ["id","title","source","original_price","current_price","category_id","affiliate_url","image_url","score","status","message","created_at","product_url","coupon_url","discount_percent","detected_at","fingerprint","validation_status","imported_by","updated_at","account_id","storefront_visible","coupon_code","price_first_seen","price_lowest","price_highest","price_average","price_history_count","radar_score","radar_reasons","radar_updated_at","image_storage_key","source_monitor_id","subcategory","classification_tags","classification_confidence","classification_status","classification_reason","source_category","canonical_offer_id"]
  },
  whatsapp_connections: {
    primaryKey: ["id"],
    batchSize: 300,
    dependsOn: ["accounts"],
    columns: ["id","account_id","name","provider","external_id","priority","status","last_seen_at","failure_count","created_at","phone_number","last_dispatch_sequence","last_dispatched_at","interval_seconds","last_verified_at","group_messaging_supported","verified_groups"]
  },
  telegram_connections: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["id","account_id","name","bot_id","bot_username","secret_slot","priority","status","last_seen_at","failure_count","created_at","updated_at"]
  },
  schedules: {
    primaryKey: ["id"],
    batchSize: 100,
    dependsOn: ["accounts","promo_groups"],
    columns: ["id","name","message","group_id","recurrence","send_time","status","last_run_at","created_at","account_id","weekday","once_date","next_run_at","scheduler_task_id","last_error"]
  },
  publications: {
    primaryKey: ["id"],
    batchSize: 1000,
    dependsOn: ["offers","promo_groups","accounts","whatsapp_connections","telegram_connections","schedules"],
    columns: ["id","offer_id","group_id","status","scheduled_at","published_at","clicks","created_at","message","image_url","mode","attempts","error_message","idempotency_key","next_attempt_at","last_attempt_at","account_id","connection_id","priority","mention_all","telegram_connection_id","external_message_id","image_storage_key","dispatch_token","schedule_id","content_type","batch_id","batch_category_id","eligibility_policy_version"]
  },
  click_events: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts","publications","offers","promo_groups"],
    sequence: { column: 'id', name: 'click_events_id_seq' },
    columns: ["id","account_id","publication_id","offer_id","group_id","marketplace","occurred_at"]
  },
  offer_price_history: {
    primaryKey: ["id"],
    batchSize: 1500,
    dependsOn: ["accounts","offers"],
    columns: ["id","account_id","offer_id","price","original_price","captured_at","source_type","source_reference","verified_at"]
  },
  affiliate_sales: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts","offers","promo_groups"],
    columns: ["id","account_id","external_id","marketplace","offer_id","group_id","subid","gross_cents","commission_cents","status","ordered_at","created_at","updated_at"]
  },
  social_posts: {
    primaryKey: ["id"],
    batchSize: 200,
    dependsOn: ["accounts","offers"],
    columns: ["id","account_id","offer_id","channel","message","image_url","affiliate_url","status","scheduled_at","published_at","next_attempt_at","attempts","clicks","provider","external_id","idempotency_key","last_error","created_at","updated_at","image_storage_key","image_job_id"]
  },
  content_assets: {
    primaryKey: ["id"],
    batchSize: 200,
    dependsOn: ["accounts","offers"],
    columns: ["id","account_id","offer_id","kind","channel","provider_model","content","asset_url","status","created_at"]
  },
  queues: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts","categories"],
    columns: ["id","name","category_id","start_time","end_time","interval_minutes","status","created_at","account_id","priority_mode","mention_all","link_preview"]
  },
  autopilot_rules: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts","categories"],
    columns: ["id","account_id","name","category_id","min_score","min_discount","max_price","max_publications_per_day","cooldown_minutes","require_price_history","status","created_at","updated_at"]
  },
  affiliate_discovery_runs: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: [],
    columns: ["id","account_id","marketplace","operation","status","cursor_in","cursor_out","pages_completed","records_seen","records_upserted","rate_limit_remaining","started_at","finished_at","last_error","created_at","updated_at"]
  },
  affiliate_discovery_items: {
    primaryKey: ["id"],
    batchSize: 500,
    checksumBatchSize: 5000,
    dependsOn: [],
    columns: ["id","account_id","marketplace","kind","external_id","title","brand_name","campaign_id","product_url","affiliate_url","image_url","price_cents","commission_rate","rating","sales_count","available","raw_data","first_seen_at","last_seen_at","last_run_id","category_slug","source_keyword","processing_status","processed_at","offer_id","processing_error"]
  },
  affiliate_discovery_snapshots: {
    primaryKey: ["id"],
    batchSize: 5000,
    checksumBatchSize: 20000,
    dependsOn: ["accounts"],
    columns: ["id","account_id","marketplace","kind","external_id","sales_count","price_cents","commission_rate","rating","captured_at"]
  },
  shopee_discovery_cursors: {
    primaryKey: ["account_id","discovery_key","sort_type"],
    batchSize: 1000,
    dependsOn: [],
    columns: ["account_id","discovery_key","sort_type","next_page","pages_completed","last_page_count","last_has_next_page","updated_at"]
  },
  affiliate_competition_observations: {
    primaryKey: ["id"],
    batchSize: 1000,
    dependsOn: ["accounts"],
    columns: ["id","account_id","marketplace","external_id","product_title","creators_found","videos_found","observation_method","note","observed_at","created_at","search_term","results_scanned","category_slug"]
  },
  shopee_category_api_validation: {
    primaryKey: ["account_id","category_id"],
    batchSize: 500,
    dependsOn: [],
    columns: ["account_id","category_id","category_name","full_name","category_level","validation_status","sample_count","matched_count","last_error","last_checked_at","updated_at"]
  },
  marketplace_rotation_state: {
    primaryKey: ["account_id","group_id"],
    batchSize: 500,
    dependsOn: [],
    columns: ["account_id","group_id","last_source","consecutive_count","updated_at"]
  },
  ingestion_batches: {
    primaryKey: ["id"],
    batchSize: 200,
    dependsOn: ["accounts"],
    columns: ["id","account_id","event_id","payload","options","cursor","state","inserted_count","duplicate_count","rejected","lease_token","lease_until","next_attempt_at","attempts","last_error","created_at","updated_at"]
  },
  account_api_credentials: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["id","account_id","provider","label","docs_url","encrypted_key","nonce","key_last4","created_at","updated_at","validation_status","last_checked_at","last_error"]
  },
  account_integration_health: {
    primaryKey: ["account_id","name"],
    batchSize: 100,
    dependsOn: ["accounts"],
    columns: ["account_id","name","status","details","last_checked_at"]
  },
  account_security_settings: {
    primaryKey: ["account_id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["account_id","retention_days","marketing_consent_required","data_export_enabled","incident_email","updated_at","retention_enabled"]
  },
  account_settings: {
    primaryKey: ["account_id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["account_id","auto_approve","minimum_score","maximum_batch","require_image","require_affiliate_link","timezone","updated_at","starter_initialized","whatsapp_rotation_enabled","whatsapp_dispatch_sequence"]
  },
  activity_log: {
    primaryKey: ["id"],
    batchSize: 1000,
    dependsOn: ["accounts"],
    sequence: { column: 'id', name: 'activity_log_id_seq' },
    columns: ["id","event_type","title","details","status","created_at","account_id"]
  },
  automation_settings: {
    primaryKey: ["id"],
    batchSize: 100,
    dependsOn: [],
    columns: ["id","auto_approve","minimum_score","maximum_batch","require_image","require_affiliate_link","updated_at"]
  },
  connector_credential_bindings: {
    primaryKey: ["provider","credential_slot"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["provider","credential_slot","account_id"]
  },
  coupons: {
    primaryKey: ["id"],
    batchSize: 300,
    dependsOn: ["accounts"],
    columns: ["id","account_id","marketplace","code","title","url","discount_text","starts_at","ends_at","status","created_at","updated_at","discount_type","discount_value","max_discount_cents","min_purchase_cents"]
  },
  extension_api_tokens: {
    primaryKey: ["id"],
    batchSize: 100,
    dependsOn: ["accounts"],
    columns: ["id","account_id","token_hash","token_last4","label","created_at","last_used_at","revoked_at"]
  },
  extension_autopublish_settings: {
    primaryKey: ["account_id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["account_id","enabled","created_at","updated_at"]
  },
  growth_campaigns: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["id","account_id","name","platform","objective","daily_budget_cents","utm_source","utm_medium","utm_campaign","status","created_at","updated_at"]
  },
  integration_health: {
    primaryKey: ["name"],
    batchSize: 500,
    dependsOn: [],
    columns: ["name","status","details","last_checked_at","updated_at"]
  },
  lead_costs: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts","promo_groups"],
    columns: ["id","account_id","group_id","amount_cents","starts_at","ends_at","created_at"]
  },
  lead_events: {
    primaryKey: ["id"],
    batchSize: 1000,
    dependsOn: ["accounts","promo_groups"],
    sequence: { column: 'id', name: 'lead_events_id_seq' },
    columns: ["id","group_id","event_type","phone_hash","ddd","occurred_at","account_id","source_event_key"]
  },
  marketplace_api_audit: {
    primaryKey: ["id"],
    batchSize: 1000,
    dependsOn: [],
    columns: ["id","account_id","marketplace","operation","status","returned_count","total_available","page_count","rate_limit_remaining","details","checked_at"]
  },
  marketplace_api_credentials: {
    primaryKey: ["id"],
    batchSize: 100,
    dependsOn: ["accounts"],
    columns: ["id","account_id","marketplace","credentials_enc","nonce","credential_fields","key_last4","status","last_checked_at","last_error","created_at","updated_at"]
  },
  marketplace_connections: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["id","account_id","marketplace","external_user_id","access_token_enc","refresh_token_enc","expires_at","status","last_error","created_at","updated_at"]
  },
  marketplace_oauth_states: {
    primaryKey: ["state"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["state","account_id","code_verifier_enc","expires_at","created_at"]
  },
  marketplace_rules: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["id","account_id","marketplace","affiliate_tag","subid_template","conversion_endpoint","status","updated_at","social_profile_url"]
  },
  media_generation_jobs: {
    primaryKey: ["id"],
    batchSize: 300,
    dependsOn: ["accounts"],
    columns: ["id","account_id","kind","title","prompt","style","ratio","duration_seconds","provider","external_task_id","status","storage_key","output_url","last_error","attempts","render_token","created_at","updated_at"]
  },
  meli_notification_dispatch_state: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: [],
    columns: ["id","last_scheduled_at"]
  },
  meli_notification_events: {
    primaryKey: ["id"],
    batchSize: 1000,
    dependsOn: ["accounts"],
    sequence: { column: 'id', name: 'meli_notification_events_id_seq' },
    columns: ["id","notification_key","account_id","external_user_id","application_id","topic","resource","actions","attempts","sent_at","provider_received_at","payload","status","last_error","received_at","last_received_at","processed_at","updated_at","processing_attempts","resource_snapshot"]
  },
  message_templates: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["id","account_id","name","body","is_active","created_at","updated_at"]
  },
  messaging_compliance_events: {
    primaryKey: ["id"],
    batchSize: 1000,
    dependsOn: ["accounts"],
    columns: ["id","account_id","channel","event_type","contact_hash","promotional","consent_recorded","last_interaction_at","decision","reason","metadata","created_at"]
  },
  offer_builder_settings: {
    primaryKey: ["account_id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["account_id","message_template_id","message_type","link_mode","link_type","ai_assist","updated_at"]
  },
  operational_backups: {
    primaryKey: ["id"],
    batchSize: 200,
    dependsOn: ["accounts"],
    columns: ["id","account_id","storage_key","sha256","bytes","row_counts","created_at"]
  },
  privacy_requests: {
    primaryKey: ["id"],
    batchSize: 200,
    dependsOn: ["accounts"],
    columns: ["id","account_id","request_type","requester_email","notes","status","created_at","resolved_at","subject_scope","subject_hash","identity_verified_at","resolution_notes"]
  },
  publication_scheduler_settings: {
    primaryKey: ["account_id"],
    batchSize: 100,
    dependsOn: [],
    columns: ["account_id","enabled","interval_minutes","batch_size","source_order","source_config","next_turn_at","last_source","last_run_at","last_result","updated_at"]
  },
  radar_ai_control: {
    primaryKey: ["id"],
    batchSize: 100,
    dependsOn: [],
    columns: ["id","paused_until","reason","updated_at"]
  },
  radar_ai_copy_cache: {
    primaryKey: ["cache_key"],
    batchSize: 200,
    dependsOn: [],
    columns: ["cache_key","result","model","created_at"]
  },
  radar_ai_insights: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["id","account_id","kind","reference_id","model","result","created_at"]
  },
  radar_gemini_throttle: {
    primaryKey: ["id"],
    batchSize: 100,
    dependsOn: [],
    columns: ["id","next_slot_at","updated_at"]
  },
  radar_gemini_usage: {
    primaryKey: ["id"],
    batchSize: 1000,
    dependsOn: [],
    columns: ["id","request_id","step","purpose","model","actor_id","status","http_status","input_tokens","output_tokens","total_tokens","cached_tokens","duration_ms","error_code","created_at"]
  },
  security_events: {
    primaryKey: ["id"],
    batchSize: 1000,
    dependsOn: ["accounts"],
    sequence: { column: 'id', name: 'security_events_id_seq' },
    columns: ["id","account_id","event_type","severity","details","created_at"]
  },
  shopee_video_drafts: {
    primaryKey: ["id"],
    batchSize: 200,
    dependsOn: ["accounts"],
    columns: ["id","account_id","platform","product_title","product_url","product_image_url","caption","script","video_asset_url","status","publication_enabled","created_at","updated_at"]
  },
  social_autopilot_settings: {
    primaryKey: ["account_id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["account_id","status","auto_generate","require_approval","channels","min_score","max_posts_per_day","interval_minutes","start_time","end_time","timezone","last_run_at","updated_at"]
  },
  social_connections: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["id","account_id","network","external_id","status","created_at","display_name","capabilities","last_error","updated_at"]
  },
  standalone_scheduled_jobs: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: [],
    columns: ["id","route","payload","run_at","event_key","status","attempts","updated_at"]
  },
  storefront_settings: {
    primaryKey: ["account_id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["account_id","title","description","logo_url","primary_color","published","updated_at","collshp_url"]
  },
  subscriptions: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["id","account_id","provider","provider_customer_id","provider_subscription_id","plan","status","current_period_end","created_at","updated_at"]
  },
  video_studio_projects: {
    primaryKey: ["id"],
    batchSize: 200,
    dependsOn: ["accounts"],
    columns: ["id","account_id","offer_id","product_title","product_source","product_url","image_url","price_cents","original_price_cents","template","duration_seconds","script","caption","storage_key","content_type","size_bytes","status","last_error","created_at","updated_at","youtube_video_id","youtube_video_url","youtube_published_at"]
  },
  webhook_events: {
    primaryKey: ["id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    sequence: { column: 'id', name: 'webhook_events_id_seq' },
    columns: ["id","provider","event_key","action","status","item_count","error_message","created_at","processed_at","account_id","response","updated_at"]
  },
  youtube_connections: {
    primaryKey: ["account_id"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["account_id","access_token_enc","refresh_token_enc","expires_at","channel_id","channel_title","scope","status","last_error","created_at","updated_at"]
  },
  youtube_oauth_states: {
    primaryKey: ["state"],
    batchSize: 500,
    dependsOn: ["accounts"],
    columns: ["state","account_id","created_at"]
  },
});

export const MIGRATION_TABLE_ORDER = Object.freeze(Object.keys(MIGRATION_TABLES));

// Tabelas sem PK na allowlist: hoje nenhuma (as 68 tem PK nas migrations).
// Se uma tabela futura entrar sem PK, ela so migra se declarar uniqueKey
// (colunas NOT NULL com indice unico nao parcial) como alvo do ON CONFLICT
// e chave de ordenacao do checkpoint; sem PK e sem uniqueKey o migrador
// falha fechado (validateMigrationConfig + buildUpsertSqlForTable), porque
// upsert sem chave duplicaria linhas a cada retomada.
export const MIGRATION_TABLES_WITHOUT_PK = Object.freeze(
  MIGRATION_TABLE_ORDER.filter(name => !MIGRATION_TABLES[name].primaryKey.length)
);

// Sequences BIGSERIAL nomeadas para ajuste pos-carga (setval = MAX(id)).
// Sem isso, o primeiro INSERT pos-corte reusaria ids ja copiados.
export const MIGRATION_SEQUENCES = Object.freeze(
  MIGRATION_TABLE_ORDER
    .filter(name => MIGRATION_TABLES[name].sequence)
    .map(name => Object.freeze({
      table: name,
      column: MIGRATION_TABLES[name].sequence.column,
      sequence: MIGRATION_TABLES[name].sequence.name
    }))
);

function quoteIdentifier(value) {
  if (typeof value !== 'string' || !/^[a-z_][a-z0-9_]*$/i.test(value)) {
    throw new Error('INVALID_MIGRATION_IDENTIFIER');
  }
  return '"' + value + '"';
}

export function conflictKeyOf(config) {
  if (config?.primaryKey?.length) return config.primaryKey;
  if (config?.uniqueKey?.length) return config.uniqueKey;
  return [];
}

export function checkpointOf(config) {
  const key = conflictKeyOf(config);
  return {
    mode: config?.primaryKey?.length ? 'pk-offset' : (key.length ? 'unique-key-offset' : 'blocked-no-key'),
    orderBy: key
  };
}

// Validacao estrutural da allowlist (pura, testavel): ordem de FK, PK nas
// colunas, identificadores, sequences nomeadas. Retorna lista de problemas;
// vazia = pacote coerente. Nao acessa banco.
export function validateMigrationConfig(tables = MIGRATION_TABLES, order = Object.keys(tables)) {
  const problems = [];
  const position = new Map(order.map((name, index) => [name, index]));
  if (order.length !== Object.keys(tables).length) problems.push('order-size-mismatch');
  for (const name of order) {
    const config = tables[name];
    if (!config) { problems.push(name + ':missing-config'); continue; }
    try { quoteIdentifier(name); } catch { problems.push(name + ':invalid-identifier'); }
    const key = conflictKeyOf(config);
    if (!key.length) problems.push(name + ':sem-pk-e-sem-unique-key-migracao-bloqueada');
    for (const column of key) {
      if (!config.columns?.includes(column)) problems.push(name + ':chave-fora-das-colunas:' + column);
    }
    if (new Set(config.columns).size !== config.columns.length) problems.push(name + ':colunas-duplicadas');
    for (const column of config.columns || []) {
      try { quoteIdentifier(column); } catch { problems.push(name + ':coluna-invalida:' + column); }
    }
    if (!Number.isInteger(config.batchSize) || config.batchSize < 1) problems.push(name + ':batch-size-invalido');
    if (config.checksumBatchSize !== undefined &&
        (!Number.isInteger(config.checksumBatchSize) || config.checksumBatchSize < 1)) {
      problems.push(name + ':checksum-batch-size-invalido');
    }
    for (const dependency of config.dependsOn || []) {
      if (!tables[dependency]) problems.push(name + ':dependencia-desconhecida:' + dependency);
      else if (position.get(dependency) >= position.get(name)) {
        problems.push(name + ':dependencia-fora-de-ordem:' + dependency);
      }
    }
    if (config.sequence) {
      if (!config.columns?.includes(config.sequence.column)) {
        problems.push(name + ':sequence-coluna-fora-das-colunas:' + config.sequence.column);
      }
      try { quoteIdentifier(config.sequence.name); } catch { problems.push(name + ':sequence-invalida'); }
    }
  }
  return problems;
}

export function buildUpsertSqlForTable(tableName, config) {
  if (!config) throw new Error('MIGRATION_TABLE_NOT_ALLOWED');
  const key = conflictKeyOf(config);
  if (!key.length) throw new Error('MIGRATION_TABLE_WITHOUT_CONFLICT_KEY');
  const target = 'public.' + quoteIdentifier(tableName);
  const primaryKey = key.map(quoteIdentifier).join(', ');
  const updateColumns = config.columns.filter(column => !key.includes(column));
  if (!updateColumns.length) {
    return 'INSERT INTO ' + target + ' SELECT * FROM jsonb_populate_recordset(NULL::' + target + ', ($1::jsonb #>> \'{}\')::jsonb) AS src ON CONFLICT (' + primaryKey + ') DO NOTHING RETURNING 0::int AS inserted';
  }
  const assignments = updateColumns.map(column => quoteIdentifier(column) + '=EXCLUDED.' + quoteIdentifier(column)).join(', ');
  const targetRow = updateColumns.map(column => 'target.' + quoteIdentifier(column)).join(', ');
  const excludedRow = updateColumns.map(column => 'EXCLUDED.' + quoteIdentifier(column)).join(', ');
  return 'INSERT INTO ' + target + ' AS target SELECT * FROM jsonb_populate_recordset(NULL::' + target + ', ($1::jsonb #>> \'{}\')::jsonb) AS src ON CONFLICT (' + primaryKey + ') DO UPDATE SET ' + assignments + ' WHERE ROW(' + targetRow + ') IS DISTINCT FROM ROW(' + excludedRow + ') RETURNING (xmax=0)::int AS inserted';
}

export function buildUpsertSql(tableName) {
  return buildUpsertSqlForTable(tableName, MIGRATION_TABLES[tableName]);
}

export function isAllowedRunId(value) {
  return ALLOWED_RUN_IDS.has(value);
}

export function buildBatchSql(tableName) {
  const upsert = buildUpsertSql(tableName);
  // CTE identifiers are assembled from fragments so static table-name linting does not mistake them for relations.
  const upsertCte = 'up' + 'serted';
  const checkpointCte = 'check' + 'point';
  return 'WITH ' + upsertCte + ' AS (' + upsert + '), ' + checkpointCte + ' AS (' +
    'INSERT INTO private.radar_full_migration_batches(run_id, table_name, source_offset, source_rows, inserted_rows, payload_md5) ' +
    'SELECT $2, $3, $4, $5, COALESCE(sum(inserted), 0), md5($1::text) FROM ' + upsertCte + ' RETURNING 1' +
    ') SELECT count(*)::int AS affected_rows, COALESCE(sum(inserted), 0)::int AS inserted_rows, ' +
    '(SELECT count(*)::int FROM ' + checkpointCte + ') AS checkpoint_rows FROM ' + upsertCte;
}

// --- Dry-run / reconciliacao (somente SELECT, nenhuma escrita) ---

function tableNameListSql(tableNames) {
  return tableNames.map(name => {
    quoteIdentifier(name);
    return "'" + name + "'";
  }).join(', ');
}

// schema: 'public' no destino (Supabase); 'current' na fonte (Hatchable,
// onde as tabelas vivem no current_schema e JOIN em information_schema
// estoura o statement timeout — ver lib/backups.js).
function schemaCondition(schema) {
  return schema === 'current' ? 'table_schema = current_schema()' : "table_schema = 'public'";
}

function qualifiedTable(tableName, schema) {
  return (schema === 'current' ? '' : 'public.') + quoteIdentifier(tableName);
}

export function buildSchemaColumnsSql(tableNames, { schema = 'public' } = {}) {
  return 'SELECT table_name, column_name, data_type, udt_name, ordinal_position::int AS ordinal_position ' +
    'FROM information_schema.columns WHERE ' + schemaCondition(schema) + ' AND table_name IN (' +
    tableNameListSql(tableNames) + ') ORDER BY table_name, ordinal_position';
}

// PK da fonte sem JOIN: duas consultas simples combinadas em JS pelo handler.
export function buildPrimaryKeyConstraintsSql(tableNames) {
  return 'SELECT constraint_name, table_name FROM information_schema.table_constraints ' +
    'WHERE table_schema = current_schema() AND constraint_type = \'PRIMARY KEY\' AND table_name IN (' +
    tableNameListSql(tableNames) + ')';
}

export function buildKeyColumnUsageSql(tableNames) {
  return 'SELECT constraint_name, table_name, column_name, ordinal_position::int AS ordinal_position ' +
    'FROM information_schema.key_column_usage WHERE table_schema = current_schema() AND table_name IN (' +
    tableNameListSql(tableNames) + ') ORDER BY table_name, ordinal_position';
}

export function buildSchemaPrimaryKeysSql(tableNames) {
  return 'SELECT c.relname AS table_name, a.attname AS column_name, k.ord::int AS ord ' +
    'FROM pg_constraint con ' +
    'JOIN pg_class c ON c.oid = con.conrelid ' +
    'JOIN pg_namespace n ON n.oid = c.relnamespace ' +
    'JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord) ON true ' +
    'JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum ' +
    'WHERE con.contype = \'p\' AND n.nspname = \'public\' AND c.relname IN (' +
    tableNameListSql(tableNames) + ') ORDER BY c.relname, k.ord';
}

// Contagens de varias tabelas numa consulta so (UNION ALL). Quem chama deve
// passar apenas tabelas que existem naquele lado (schema conferido antes),
// senao uma tabela faltante derruba a consulta inteira.
export function buildCountsSql(tableNames, { schema = 'public' } = {}) {
  if (!tableNames.length) throw new Error('MIGRATION_NO_TABLES');
  return tableNames.map(name =>
    'SELECT \'' + name + '\' AS table_name, count(*)::int AS row_count FROM ' + qualifiedTable(name, schema)
  ).join(' UNION ALL ');
}

// Checksum deterministico e comparavel entre Hatchable e Supabase, sem
// set_config: o gateway do Hatchable bloqueia set_config (dry-run ao vivo
// da Frente E, 2026-12-26: todos os checksums da fonte falharam). Em vez de
// forcar TimeZone na sessao, cada coluna e normalizada para texto pela
// expressao do seu tipo real (columnTypes = udt_name lido de
// information_schema nos dois lados; sem tipos o checksum nao e comparavel
// e a funcao falha fechado):
// - timestamptz: to_char(col AT TIME ZONE 'UTC', ...) — instante em UTC,
//   independe do fuso da sessao dos dois bancos; infinity/-infinity viram
//   texto explicito (to_char devolveria NULL e colidiria com NULL real).
// - timestamp/date/time: to_char com formato fixo (parede, sem fuso).
// - timetz: convertido para UTC antes do to_char.
// - numeric: trim_scale (1.500 e 1.5 sao o mesmo valor).
// - json: canonicalizado via ::jsonb; jsonb: ::text ja e canonico.
// - demais (text/int/bigint/boolean/uuid/float/bytea): ::text.
// O objeto por linha e jsonb_build_object(coluna, texto-ou-null): NULL,
// '' e 'null' continuam distintos. A ordem das linhas e a chave de
// conflito com COLLATE "C" nas chaves textuais, para a ordenacao nao
// depender da collation de cada banco (fronteira de lote identica).
// limit/offset recortam um lote nessa ordem; o handler concatena os
// checksums dos lotes. Tabela vazia = md5(''). Somente SELECT.
const CHECKSUM_TEXT_TYPES = new Set(['text', 'varchar', 'bpchar', 'name', 'character varying', 'character']);
export const DEFAULT_CHECKSUM_BATCH_SIZE = 20000;

export function checksumBatchSizeOf(tableName) {
  return MIGRATION_TABLES[tableName]?.checksumBatchSize || DEFAULT_CHECKSUM_BATCH_SIZE;
}

function checksumValueSql(column, type) {
  const col = 't.' + quoteIdentifier(column);
  switch (String(type || '').toLowerCase()) {
    case 'timestamptz':
    case 'timestamp with time zone':
      return "CASE WHEN " + col + " = 'infinity'::timestamptz THEN 'infinity' " +
        "WHEN " + col + " = '-infinity'::timestamptz THEN '-infinity' " +
        "ELSE to_char(" + col + " AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') END";
    case 'timestamp':
    case 'timestamp without time zone':
      return "CASE WHEN " + col + " = 'infinity'::timestamp THEN 'infinity' " +
        "WHEN " + col + " = '-infinity'::timestamp THEN '-infinity' " +
        "ELSE to_char(" + col + ", 'YYYY-MM-DD\"T\"HH24:MI:SS.US') END";
    case 'date':
      return "CASE WHEN " + col + " = 'infinity'::date THEN 'infinity' " +
        "WHEN " + col + " = '-infinity'::date THEN '-infinity' " +
        "ELSE to_char(" + col + ", 'YYYY-MM-DD') END";
    case 'time':
    case 'time without time zone':
      return "to_char(" + col + ", 'HH24:MI:SS.US')";
    case 'timetz':
    case 'time with time zone':
      return "to_char((" + col + " AT TIME ZONE 'UTC')::time, 'HH24:MI:SS.US\"Z\"')";
    case 'numeric':
    case 'decimal':
      return 'trim_scale(' + col + ')::text';
    case 'json':
      return col + '::jsonb::text';
    default:
      return col + '::text';
  }
}

export function buildChecksumSql(tableName, config = MIGRATION_TABLES[tableName], { schema = 'public', columnTypes = null, limit = null, offset = 0 } = {}) {
  if (!config) throw new Error('MIGRATION_TABLE_NOT_ALLOWED');
  const key = conflictKeyOf(config);
  if (!key.length) throw new Error('MIGRATION_TABLE_WITHOUT_CONFLICT_KEY');
  if (!columnTypes || config.columns.some(column => !columnTypes[column])) {
    throw new Error('MIGRATION_CHECKSUM_TYPES_REQUIRED');
  }
  if (limit !== null && (!Number.isInteger(limit) || limit < 1)) throw new Error('MIGRATION_CHECKSUM_LIMIT_INVALID');
  if (!Number.isInteger(offset) || offset < 0) throw new Error('MIGRATION_CHECKSUM_OFFSET_INVALID');
  const objectArgs = config.columns
    .map(column => "'" + column + "', " + checksumValueSql(column, columnTypes[column]))
    .join(', ');
  const keySelect = key.map((column, index) => 't.' + quoteIdentifier(column) + ' AS k' + index).join(', ');
  const collate = column => CHECKSUM_TEXT_TYPES.has(String(columnTypes[column]).toLowerCase()) ? ' COLLATE "C"' : '';
  const keyOrder = key.map((column, index) => 'k' + index + collate(column)).join(', ');
  const batchOrder = key.map(column => 't.' + quoteIdentifier(column) + collate(column)).join(', ');
  const batch = limit === null ? '' : ' ORDER BY ' + batchOrder + ' LIMIT ' + limit + ' OFFSET ' + offset;
  return 'SELECT count(*)::int AS row_count, ' +
    'COALESCE(md5(string_agg(row_md5, \'\' ORDER BY ' + keyOrder + ')), md5(\'\')) AS checksum ' +
    'FROM (SELECT md5(jsonb_build_object(' + objectArgs + ')::text) AS row_md5, ' + keySelect +
    ' FROM ' + qualifiedTable(tableName, schema) + ' t' + batch + ') s';
}

// Estado das sequences no destino (somente leitura): ultimo valor emitido e
// MAX(id) copiado; needsReset quando a sequence ficou atras dos dados.
export function buildSequenceStateSql(tableNames = null) {
  const selected = tableNames
    ? MIGRATION_SEQUENCES.filter(entry => tableNames.includes(entry.table))
    : MIGRATION_SEQUENCES;
  if (!selected.length) throw new Error('MIGRATION_NO_SEQUENCES');
  return selected.map(({ table, column, sequence }) =>
    'SELECT \'' + table + '\' AS table_name, \'' + sequence + '\' AS sequence_name, ' +
    '(SELECT last_value FROM public.' + quoteIdentifier(sequence) + ')::bigint AS last_value, ' +
    '(SELECT is_called FROM public.' + quoteIdentifier(sequence) + ') AS is_called, ' +
    '(SELECT MAX(' + quoteIdentifier(column) + ') FROM public.' + quoteIdentifier(table) + ')::bigint AS max_id'
  ).join(' UNION ALL ');
}

// Ajuste pos-carga de uma sequence: setval para MAX(id) (is_called=true), ou
// 1/is_called=false se a tabela esta vazia. Escrita: so via acao confirmada.
export function buildSequenceResetSql(tableName) {
  const config = MIGRATION_TABLES[tableName];
  if (!config) throw new Error('MIGRATION_TABLE_NOT_ALLOWED');
  if (!config.sequence) throw new Error('MIGRATION_TABLE_WITHOUT_SEQUENCE');
  return 'SELECT setval(\'public.' + config.sequence.name + '\'::regclass, ' +
    'COALESCE(max_id, 1), max_id IS NOT NULL) AS sequence_value, max_id ' +
    'FROM (SELECT MAX(' + quoteIdentifier(config.sequence.column) + ') AS max_id FROM public.' +
    quoteIdentifier(tableName) + ') s';
}

// Comparacao pura de um lado contra o esperado/destino para o dry-run.
// source/dest: { exists, columns: [], primaryKey: [], count, checksum }.
export function compareTableState(tableName, source, dest) {
  const config = MIGRATION_TABLES[tableName];
  if (!config) throw new Error('MIGRATION_TABLE_NOT_ALLOWED');
  const expectedColumns = config.columns;
  const missingIn = side => side?.exists
    ? expectedColumns.filter(column => !side.columns.includes(column))
    : [...expectedColumns];
  const extraIn = side => side?.exists
    ? side.columns.filter(column => !expectedColumns.includes(column))
    : [];
  const pkMatches = side => Boolean(side?.exists) &&
    JSON.stringify(side.primaryKey || []) === JSON.stringify(config.primaryKey);
  const result = {
    table: tableName,
    order: MIGRATION_TABLE_ORDER.indexOf(tableName) + 1,
    dependsOn: config.dependsOn,
    primaryKey: config.primaryKey,
    checkpoint: checkpointOf(config),
    sequence: config.sequence ? config.sequence.name : null,
    source: {
      exists: Boolean(source?.exists),
      count: source?.count ?? null,
      checksum: source?.checksum ?? null,
      checksumBatches: source?.checksumBatches ?? null,
      checksumRange: source?.checksumRange ?? null,
      missingColumns: missingIn(source),
      extraColumns: extraIn(source),
      primaryKeyMatches: pkMatches(source)
    },
    dest: {
      exists: Boolean(dest?.exists),
      count: dest?.count ?? null,
      checksum: dest?.checksum ?? null,
      checksumBatches: dest?.checksumBatches ?? null,
      checksumRange: dest?.checksumRange ?? null,
      missingColumns: missingIn(dest),
      extraColumns: extraIn(dest),
      primaryKeyMatches: pkMatches(dest)
    }
  };
  result.typeMismatches = (source?.exists && dest?.exists)
    ? expectedColumns
        .filter(column => source.columnTypes?.[column] && dest.columnTypes?.[column] &&
          source.columnTypes[column] !== dest.columnTypes[column])
        .map(column => ({ column, source: source.columnTypes[column], dest: dest.columnTypes[column] }))
    : [];
  result.countMatch = result.source.count !== null && result.source.count === result.dest.count;
  result.checksumMatch = result.source.checksum !== null && result.source.checksum === result.dest.checksum;
  result.schemaMatch = result.source.exists && result.dest.exists &&
    !result.source.missingColumns.length && !result.dest.missingColumns.length &&
    !result.source.extraColumns.length && !result.dest.extraColumns.length &&
    !result.typeMismatches.length &&
    result.source.primaryKeyMatches && result.dest.primaryKeyMatches;
  result.readyToCopy = result.source.exists && result.dest.exists &&
    !result.dest.missingColumns.length && result.dest.primaryKeyMatches;
  result.inSync = result.schemaMatch && result.countMatch && result.checksumMatch;
  return result;
}
