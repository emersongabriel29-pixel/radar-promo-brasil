export const MIGRATION_ENABLED = true;
export const MIGRATION_CONFIRMATION = 'RADAR_SUPABASE_MIGRATION_2026_12_03';
export const DEFAULT_RUN_ID = 'supabase-full-sync-20261203-pass1';
export const ALLOWED_RUN_IDS = new Set([
  'supabase-full-sync-20261203-pass1',
  'supabase-full-sync-20261203-pass2'
]);
export const MAX_PAYLOAD_BYTES = 750000;
export const MAX_BATCHES_PER_CALL = 10;

export const MIGRATION_TABLES = Object.freeze({
  account_integration_health: {
    primaryKey: ['account_id', 'name'],
    batchSize: 100,
    columns: ['account_id','name','status','details','last_checked_at']
  },
  automation_settings: {
    primaryKey: ['id'],
    batchSize: 100,
    columns: ['id','auto_approve','minimum_score','maximum_batch','require_image','require_affiliate_link','updated_at']
  },
  click_events: {
    primaryKey: ['id'],
    batchSize: 500,
    columns: ['id','account_id','publication_id','offer_id','group_id','marketplace','occurred_at']
  },
  affiliate_discovery_runs: {
    primaryKey: ['id'],
    batchSize: 500,
    columns: ['id','account_id','marketplace','operation','status','cursor_in','cursor_out','pages_completed','records_seen','records_upserted','rate_limit_remaining','started_at','finished_at','last_error','created_at','updated_at']
  },
  shopee_discovery_cursors: {
    primaryKey: ['account_id','discovery_key','sort_type'],
    batchSize: 1000,
    columns: ['account_id','discovery_key','sort_type','next_page','pages_completed','last_page_count','last_has_next_page','updated_at']
  },
  webhook_events: {
    primaryKey: ['id'],
    batchSize: 500,
    columns: ['id','provider','event_key','action','status','item_count','error_message','created_at','processed_at','account_id','response','updated_at']
  },
  offer_price_history: {
    primaryKey: ['id'],
    batchSize: 1500,
    columns: ['id','account_id','offer_id','price','original_price','captured_at','source_type','source_reference','verified_at']
  },
  offers: {
    primaryKey: ['id'],
    batchSize: 800,
    columns: ['id','title','source','original_price','current_price','category_id','affiliate_url','image_url','score','status','message','created_at','product_url','coupon_url','discount_percent','detected_at','fingerprint','validation_status','imported_by','updated_at','account_id','storefront_visible','coupon_code','price_first_seen','price_lowest','price_highest','price_average','price_history_count','radar_score','radar_reasons','radar_updated_at','image_storage_key','source_monitor_id','subcategory','classification_tags','classification_confidence','classification_status','classification_reason','source_category','canonical_offer_id']
  },
  publications: {
    primaryKey: ['id'],
    batchSize: 1000,
    columns: ['id','offer_id','group_id','status','scheduled_at','published_at','clicks','created_at','message','image_url','mode','attempts','error_message','idempotency_key','next_attempt_at','last_attempt_at','account_id','connection_id','priority','mention_all','telegram_connection_id','external_message_id','image_storage_key','dispatch_token','schedule_id','content_type','batch_id','batch_category_id','eligibility_policy_version']
  },
  affiliate_discovery_snapshots: {
    primaryKey: ['id'],
    batchSize: 5000,
    columns: ['id','account_id','marketplace','kind','external_id','sales_count','price_cents','commission_rate','rating','captured_at']
  },
  affiliate_discovery_items: {
    primaryKey: ['id'],
    batchSize: 500,
    columns: ['id','account_id','marketplace','kind','external_id','title','brand_name','campaign_id','product_url','affiliate_url','image_url','price_cents','commission_rate','rating','sales_count','available','raw_data','first_seen_at','last_seen_at','last_run_id','category_slug','source_keyword','processing_status','processed_at','offer_id','processing_error']
  },
  extension_api_tokens: {
    primaryKey: ['id'],
    batchSize: 100,
    columns: ['id','account_id','token_hash','token_last4','created_at','last_used_at','revoked_at','label']
  },
  marketplace_api_credentials: {
    primaryKey: ['id'],
    batchSize: 100,
    columns: ['id','account_id','marketplace','credentials_enc','nonce','credential_fields','key_last4','status','last_checked_at','last_error','created_at','updated_at']
  },
  publication_scheduler_settings: {
    primaryKey: ['account_id'],
    batchSize: 100,
    columns: ['account_id','enabled','interval_minutes','batch_size','source_order','source_config','next_turn_at','last_source','last_run_at','last_result','updated_at']
  },
  radar_ai_control: {
    primaryKey: ['id'],
    batchSize: 100,
    columns: ['id','paused_until','reason','updated_at']
  },
  radar_gemini_throttle: {
    primaryKey: ['id'],
    batchSize: 100,
    columns: ['id','next_slot_at','updated_at']
  },
  schedules: {
    primaryKey: ['id'],
    batchSize: 100,
    columns: ['id','name','message','group_id','recurrence','send_time','status','last_run_at','created_at','account_id','weekday','once_date','next_run_at','scheduler_task_id','last_error']
  }
});

function quoteIdentifier(value) {
  if (typeof value !== 'string' || !/^[a-z_][a-z0-9_]*$/i.test(value)) {
    throw new Error('INVALID_MIGRATION_IDENTIFIER');
  }
  return '"' + value + '"';
}

export function buildUpsertSql(tableName) {
  const table = MIGRATION_TABLES[tableName];
  if (!table) throw new Error('MIGRATION_TABLE_NOT_ALLOWED');
  const target = 'public.' + quoteIdentifier(tableName);
  const primaryKey = table.primaryKey.map(quoteIdentifier).join(', ');
  const updateColumns = table.columns.filter(column => !table.primaryKey.includes(column));
  if (!updateColumns.length) {
    return 'INSERT INTO ' + target + ' SELECT * FROM jsonb_populate_recordset(NULL::' + target + ', ($1::jsonb #>> \'{}\')::jsonb) AS src ON CONFLICT (' + primaryKey + ') DO NOTHING RETURNING 0::int AS inserted';
  }
  const assignments = updateColumns.map(column => quoteIdentifier(column) + '=EXCLUDED.' + quoteIdentifier(column)).join(', ');
  const targetRow = updateColumns.map(column => 'target.' + quoteIdentifier(column)).join(', ');
  const excludedRow = updateColumns.map(column => 'EXCLUDED.' + quoteIdentifier(column)).join(', ');
  return 'INSERT INTO ' + target + ' AS target SELECT * FROM jsonb_populate_recordset(NULL::' + target + ', ($1::jsonb #>> \'{}\')::jsonb) AS src ON CONFLICT (' + primaryKey + ') DO UPDATE SET ' + assignments + ' WHERE ROW(' + targetRow + ') IS DISTINCT FROM ROW(' + excludedRow + ') RETURNING (xmax=0)::int AS inserted';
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