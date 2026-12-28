import { medicationProductSql } from './product-safety.js';
import { scheduler } from 'hatchable';
import { db } from 'lib/radar-db.js';
import { loadPilotConfig } from './pilot.js';
import { parsePilotConfig, planPilotArm } from './pilot-core.js';
import { selectWhatsappDestination } from './whatsapp-destination-core.js';
import { loadWhatsappChannelReady, loadWhatsappPilotContainment } from './whatsapp-containment.js';
import { canEnterOfferFlow } from './offer-flow-policy.js';
// Destination routing is resolved per platform, source and offer category.
// Lomadee link-read validation is not a publication prerequisite.
import { calculateRadarScore } from './radar.js';
import { message } from './automation.js';
import { classifyProduct } from './category-classifier.js';
import { selectCategoryGroupIds } from './category-routing.js';
import { candidateTier, planEnqueue } from './queue-core.js';
import { loadQueueLimits, queueDepths, queueComposition } from './queue-health.js';
import { publicationPrioritySql, discoveryPriorityJoin, salesOrderSql } from './publication-priority.js';
import {
  AUTO_APPROVAL_MARKER, SELECTION_PAGE_SIZE, effectiveSelectionPriority,
  parseSelectionMaxScan, pendingAgingBonusSql, planAutoApproval,
  selectionHeadBlocked, shouldContinueSelectionScan,
} from './auto-selection.js';
import { notExpired48hSql } from './offer-expiry-core.js';
import { recordPolicyDecision, saoPauloDayKey } from './policy-gate.js';
import { validateOfferMedia } from './media-policy.js';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function transactionWithBackoff(statements) {
  const delays = [600, 1200, 2500, 5000, 8000];
  for (let attempt = 0; ; attempt++) {
    try { return await db.transaction(statements); }
    catch (error) {
      const detail = (String(error?.code || '') + ' ' + String(error?.message || '')).toLowerCase();
      const limited = detail.includes('rate_limited') || detail.includes('rate limit exceeded for db/transaction');
      if (!limited || attempt >= delays.length) throw error;
      await pause(delays[attempt] + Math.floor(Math.random() * 500));
    }
  }
}

export async function evaluateMatches(accountId, sourceFilter = '', options = {}) {
  const rules = (await db.query("SELECT * FROM autopilot_rules WHERE account_id=$1 AND status='ACTIVE' ORDER BY min_score DESC,updated_at DESC", [accountId])).rows;
  const batchSize = Math.min(SELECTION_PAGE_SIZE, Math.max(1, Math.floor(Number(options?.batchSize) || SELECTION_PAGE_SIZE)));
  const offset = Math.max(0, Math.floor(Number(options?.offset) || 0));
  const offerIds=Array.isArray(options?.offerIds)?[...new Set(options.offerIds.map(String))]:null;
  // Modelo automático (Emerson, 2026-12-26): a avaliação é só na saída da
  // API — o ranking composto (publicationPrioritySql: radar 25% + rating
  // 20% + vendas 12% + desconto 12% + histórico 10% + loja oficial 10% +
  // comissão 5% + Choice 3% + origem BR 2% + marca 1%) ordena quem entra
  // na fila, não só a saída no Telegram. J2 (2026-12-27): prioridade
  // efetiva = ranking + bônus de espera do PENDING (anti-starvation,
  // lib/auto-selection.js); desempate por preço oficial mais recente e
  // depois oferta MAIS ANTIGA (antes: mais recente, mecanismo do
  // starvation). J6: filtro de leitura das 48h — oferta vencida sem
  // revalidação não ocupa a cabeça do seletor antes do cron do minuto 23.
  // Sem limiar comercial mínimo.
  // ARCHIVED (expirada 48h) só volta se já houver preço oficial ≤24h
  // batendo com o preço atual (revalidação nova); REJECTED nunca volta.
  const offers = (await db.query(`SELECT o.id,o.account_id,o.title,o.source,o.source_category,o.category_id,o.subcategory,o.classification_tags,o.classification_status,o.status,o.validation_status,o.current_price,o.original_price,o.price_lowest,o.price_average,o.price_history_count,o.coupon_code,o.coupon_url,o.affiliate_url,o.image_url,o.image_storage_key,o.created_at,o.product_url,o.discount_percent,o.fingerprint,o.canonical_offer_id,d.brand_name AS discovery_brand_name,d.commission_rate AS discovery_commission_rate,d.sales_count AS discovery_sales_count, ${publicationPrioritySql('p','o','d')} AS publication_priority, ph.verified_at AS official_verified_at, (ph.verified_at IS NOT NULL AND ph.verified_at>=now()-interval '24 hours' AND ph.verified_at<=now() AND ph.price=o.current_price AND ph.original_price IS NOT DISTINCT FROM o.original_price) AS official_price_fresh FROM offers o ${discoveryPriorityJoin('o','d')} LEFT JOIN LATERAL (SELECT verified_at,price,original_price FROM offer_price_history WHERE account_id=o.account_id AND offer_id=o.id AND source_type='OFFICIAL_API' AND verified_at IS NOT NULL ORDER BY verified_at DESC LIMIT 1) ph ON true WHERE o.account_id=$1 AND NOT ${medicationProductSql('o')} AND (COALESCE(o.imported_by,'')<>'CHROME_EXTENSION' OR o.status IN ('APPROVED','READY') OR EXISTS(SELECT 1 FROM extension_autopublish_settings ext WHERE ext.account_id=o.account_id AND ext.enabled=true)) AND (o.status IN ('APPROVED','PENDING','READY','NEEDS_REVIEW') OR (o.status='ARCHIVED' AND ph.verified_at>=now()-interval '24 hours' AND ph.verified_at<=now() AND ph.price=o.current_price AND ph.original_price IS NOT DISTINCT FROM o.original_price)) AND ($2='' OR o.source=$2) AND ($4::text[] IS NULL OR o.id=ANY($4::text[])) AND NULLIF(trim(o.title),'') IS NOT NULL AND o.current_price>0 AND COALESCE(o.validation_status,'') <> 'REJECTED' AND NULLIF(trim(o.affiliate_url),'') LIKE 'https://%' AND NOT EXISTS(SELECT 1 FROM publications p WHERE p.account_id=o.account_id AND p.offer_id=o.id) AND ${notExpired48hSql('o')} ORDER BY ${salesOrderSql('d')} DESC, (${publicationPrioritySql('p','o','d')} + ${pendingAgingBonusSql('o')}) DESC, ph.verified_at DESC NULLS LAST, o.created_at ASC, d.commission_rate DESC NULLS LAST, o.id ASC LIMIT $3 OFFSET $5`, [accountId, sourceFilter, batchSize, offerIds, offset])).rows;
  const matches = [];
  const scoreUpdates = [];
  const blockedMedication = 0;
  for (const offer of offers) {
    const radar = calculateRadarScore({ currentPrice: offer.current_price, originalPrice: offer.original_price, lowestPrice: offer.price_lowest, averagePrice: offer.price_average, historyCount: offer.price_history_count, title: offer.title, coupon: Boolean(offer.coupon_code || offer.coupon_url) });
    const discount = offer.original_price > offer.current_price ? Math.round((offer.original_price - offer.current_price) * 100 / offer.original_price) : 0;
    // The radar score is informational only; publication eligibility uses explicit commercial and safety rules.
    const matchedRules = rules; // Rules remain visible as routing/preferences; no commercial threshold blocks an offer.
    scoreUpdates.push({ id: offer.id, score: radar.score, reasons: radar.reasons.join(' • ') });
    const basePriority = Math.max(0, Math.min(100, Math.round(Number(offer.publication_priority) || 0)));
    matches.push({ offer, radar, discount, matchedRules, basePriority, priority: Math.round(effectiveSelectionPriority({ priority: basePriority, status: offer.status, createdAt: offer.created_at })), officialPriceFresh: offer.official_price_fresh === true, officialVerifiedAt: offer.official_verified_at || null });
  }
  if (scoreUpdates.length && options?.dryRun !== true) {
    await db.query("UPDATE offers o SET radar_score=u.score,radar_reasons=u.reasons,radar_updated_at=now() FROM jsonb_to_recordset($1::jsonb) AS u(id text,score integer,reasons text) WHERE o.id=u.id AND o.account_id=$2", [JSON.stringify(scoreUpdates), accountId]);
  }
  return { rules, matches, evaluated: offers.length, blockedMedication, batchSize, offset };
}

export async function enqueueMatches(accountId, requestedOfferId = '', options = {}) {
  // Modo piloto seguro (Frente A, 2026-12-26): padrão "pilot" (teto pequeno
  // + espaçamento no entregador); "dry-run" é prévia real — não enfileira,
  // não aprova, não arma o Telegram. "live" só com configuração explícita.
  const pilot = options?.pilot ? parsePilotConfig(options.pilot) : await loadPilotConfig();
  const dryRun = options?.dryRun === true || pilot.mode === 'dry-run';
  options = { ...options, dryRun };
  if (requestedOfferId) options = { ...options, offerIds: [requestedOfferId] };
  // Regra Master: categoria, +18, score, desconto, comissão, avaliação e classificação REVIEW não bloqueiam o fluxo.
  // REJECTED permanece fora (rejeição manual é override respeitado).
  // Modelo automático (Emerson, 2026-12-26), substituindo a trava de
  // aprovação humana da Fase 1: aprovação automática por ranking composto
  // somente até encher o freio (56/destino, 672 total). Elegível factual
  // sem preço oficial ≤24h batendo com o preço atual NÃO entra na fila
  // (fila só com item entregável): fica PENDING, reranqueia no próximo
  // ciclo após revalidação e expira em 48h sem ela. Quem cabe no freio
  // vira APPROVED com marcador AUTO_APPROVED_RANKING_V1 na mesma transação
  // do INSERT da publicação; o claim (lib/delivery.js) continua exigindo
  // APPROVED/PUBLISHED + preço oficial ≤24h. ARCHIVED revalidada entra
  // pelo mesmo caminho (canEnterOfferFlow é relaxado só nesse caso já
  // filtrado na consulta: preço oficial fresco comprovado).
  const flowEligible = x => canEnterOfferFlow(x.offer).eligible
    || (String(x.offer.status).toUpperCase() === 'ARCHIVED' && x.officialPriceFresh);
  const groups = (await db.query(
    "SELECT id,name,platform,category_id,external_id,status,whatsapp_destination_type FROM promo_groups WHERE account_id=$1 AND status='ACTIVE' AND NULLIF(trim(external_id),'') IS NOT NULL ORDER BY platform,id",
    [accountId]
  )).rows;
  // WhatsApp alinhado (Frente A): GROUP só com conexão verificada (ponte n8n)
  // e CHANNEL só com API configurada + flag ligado (entregador de canal).
  // Sem destino entregável, nenhum candidato WhatsApp ocupa o freio.
  // Contenção piloto (Stitch/Emerson): automático WhatsApp como os demais
  // canais, mas só destino da lista explícita com a etapa aberta; fora da
  // lista, mesmo válido, não enfileira nem ocupa o freio.
  const whatsappContext = { connections: [], channelEnabled: false, channelApiConfigured: false, pilotOpen: false, pilotDestinationIds: [] };
  if (groups.some(group => group.platform === 'WHATSAPP')) {
    whatsappContext.connections = (await db.query(
      "SELECT status,external_id,group_messaging_supported,verified_groups,last_verified_at FROM whatsapp_connections WHERE account_id=$1 AND status='ACTIVE'",
      [accountId]
    )).rows;
    const [containment, channel] = await Promise.all([
      loadWhatsappPilotContainment(), loadWhatsappChannelReady(),
    ]);
    Object.assign(whatsappContext, containment, channel);
  }
  const categories = (await db.query('SELECT id,name,keywords FROM categories WHERE account_id=$1',[accountId])).rows;
  // Fronteira do dia da porta única: America/Sao_Paulo sempre (chave de
  // idempotência e tetos diários), independente do timezone da conta.
  const day = saoPauloDayKey();

  // J2 (2026-12-27): varredura além do corte de 200 com backfill por
  // destino. Antes, uma página só: 200 primeiros inelegíveis (sem preço
  // oficial fresco) ou roteados só para destino cheio travavam a cabeça e
  // a oferta válida seguinte nunca era vista. Agora pagina (OFFSET na
  // mesma ordenação por prioridade efetiva) enquanto houver vaga no freio
  // não preenchida, até o teto de varredura (proteção de quota, não
  // elegibilidade). Destino cheio pula dentro do plano e a varredura
  // continua buscando candidato para os destinos com vaga. Cabeça ainda
  // travada no teto vira alerta (selectionScan.headBlocked + log).
  const queueLimits = await loadQueueLimits();
  const depthsBefore = await queueDepths(db, accountId);
  const compositionBefore = await queueComposition(db, accountId);
  const enqueueOptions = {
    selectionWindowPerDestination: pilot.mode === 'pilot' ? pilot.maxPerDestinationDay : null,
    existingByGroupSource: compositionBefore.byGroupSource,
    existingByGroupCategory: compositionBefore.byGroupCategory,
  };
  const headroom = Math.max(0, queueLimits.total - depthsBefore.total);
  const maxScan = requestedOfferId ? SELECTION_PAGE_SIZE : parseSelectionMaxScan(options?.maxScan);
  const matches = [];
  const candidates = [];
  let evaluated = 0, blockedMedication = 0, batchSize = SELECTION_PAGE_SIZE;
  let scanned = 0, pages = 0, pageFull = false, whatsappSkippedNoDestination = 0, mediaBlocked = 0;
  let plan = planEnqueue([], depthsBefore.byGroup, depthsBefore.total, queueLimits);
  const buildPageCandidates = async (pageMatches) => {
    const pageApproved = pageMatches.filter(x => x.offer.status !== 'REJECTED'
      && flowEligible(x)
      && (!requestedOfferId || x.offer.id === requestedOfferId));
    let pageWhatsappSkipped = 0;
    // Limitado às ofertas deste lote (antes lia DISTINCT da tabela inteira,
    // que cresce sem parar e pesava no timeout da fila).
    const matchOfferIds = [...new Set(pageMatches.map(item => item.offer.id))];
    const previouslyQueuedOffers = new Set(matchOfferIds.length ? (await db.query(
      "SELECT DISTINCT offer_id FROM publications WHERE account_id=$1 AND offer_id=ANY($2::text[])",
      [accountId, matchOfferIds]
    )).rows.map(row => row.offer_id) : []);
    // Do not backfill newly added destinations with offers that already entered publication.
    // Porta única: mídia inválida cai pra texto (decisão 2026-12-27
    // 22:04) — entra na fila, contada e registrada no resumo.
    const mediaChecked = pageApproved.map(item => ({
      item,
      media: validateOfferMedia({ imageUrl: item.offer.image_url, imageStorageKey: item.offer.image_storage_key }),
    }));
    const pageMediaBlocked = mediaChecked.filter(x => !x.media.valid).length; // = fallback texto
    const queueCandidates = mediaChecked.map(x => x.item)
      .filter(item => !previouslyQueuedOffers.has(item.offer.id)
        && item.officialPriceFresh
        && flowEligible(item));
    const pageCandidates = [];
    for (const item of queueCandidates) {
      const offer = item.offer;
      const telegramGroups = groups.filter(group => group.platform === 'TELEGRAM');
      const tags = Array.isArray(offer.classification_tags)
        ? offer.classification_tags.map(tag => String(tag).toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, ''))
        : [];
      const title = Array.from(String(offer.title || '').toLowerCase().normalize('NFD')).filter(character => { const code = character.codePointAt(0); return code < 768 || code > 879; }).join('');
      // Route to Auto/Moto only when the product itself is an automotive part/accessory.
      // Incidental compatibility/use mentions (e.g. "adesivo para motocicleta" or
      // "action camera ... motocicletas") must not send unrelated products to this group.
      const automotiveProductIntent = [
        'pneu para carro','pneu de carro','pneu automotivo','pneus automotivos','pneu de moto','pneu para moto',
        'bateria automotiva','compressor de ar portatil para pneu','compressor portatil para pneu',
        'calibrador de pneu','macaco hidraulico','chave de roda','kit reparo de pneu','tapete automotivo',
        'capa banco carro','capa de banco carro','camera veicular','camera de re','sensor de estacionamento',
        'multimidia automotiva','radio automotivo','som automotivo','alto falante automotivo','carregador veicular',
        'suporte celular para carro','farol automotivo','lanterna automotiva','retrovisor automotivo',
        'pastilha de freio','disco de freio','filtro de oleo','filtro de ar automotivo','vela de ignicao',
        'amortecedor automotivo','correia dentada','escapamento de moto','pecas automotivas','pecas para moto',
        'acessorios automotivos','acessorios para moto','capacete para moto','bau para moto','manopla de moto',
        'protetor de carenagem'
      ].some(term => title.includes(term));
      const isAutomotive = offer.category_id === '91ec3fe3-138e-4506-9702-6c2f8950f0d1'
        || tags.some(tag => /^(automotivo|auto-moto-pecas|acessorios-automotivos|pecas-automotivas)$/.test(tag))
        || automotiveProductIntent;
      const isBaby = offer.category_id === 'cat-bebes'
        || tags.some(tag => /bebes|kids|infantil|criancas/.test(tag));
      // Marketplace is never evidence of shipping origin: both AliExpress and Shopee
      // can contain domestic-stock products. Route only when the offer has an explicit
      // imported classification supplied by verified logistics metadata or human review.
      const isImported = offer.category_id === 'cat-importados'
        || tags.some(tag => /^(importado|produto-importado|envio-internacional-verificado)$/.test(tag));
      const selectedTelegram = new Set();
      const generalGroup = telegramGroups.find(group =>
        group.category_id === 'cat-gerais' || /ofertas/i.test(group.name || ''));

      // Main Telegram destination is universal. Every other active Telegram group
      // is an additional destination when its category matches the offer category.
      if (generalGroup) selectedTelegram.add(generalGroup.id);
      const inferred = classifyProduct({ title: offer.title, sourceCategory: offer.source_category || '' });
      const inferredCategory = categories.find(category => String(category.name || '').toLowerCase() === String(inferred.category || '').toLowerCase());
      // Reclassify confidently matched non-manual offers regardless of marketplace/store.
      // Explicit human category choices remain authoritative.
      if (inferredCategory && Number(inferred.confidence) >= 0.80 && offer.classification_status !== 'MANUAL' && offer.classification_status !== 'REVIEW') {
        offer.category_id = inferredCategory.id;
        offer.subcategory = inferred.subcategory;
        offer.classification_tags = inferred.tags;
        if (!dryRun) await db.query("UPDATE offers SET category_id=$1,subcategory=$2,classification_tags=$3::jsonb,classification_confidence=$4,classification_status=$5,classification_reason=$6 WHERE id=$7 AND account_id=$8 AND COALESCE(classification_status, '') <> 'MANUAL'", [inferredCategory.id,inferred.subcategory,JSON.stringify(inferred.tags),inferred.confidence,'AUTO',inferred.reason,offer.id,accountId]);
      }
      // A category group is a strict destination, not a keyword-based extra destination.
      // This prevents unrelated products (e.g. technology or pet supplies mentioning
      // a home keyword) from being queued to Casa & Lar or another niche group.
      for (const groupId of selectCategoryGroupIds(offer.category_id, telegramGroups)) selectedTelegram.add(groupId);

      // Preserve the established special routing for imported offers and legacy
      // groups whose category metadata may not yet match the offer taxonomy.
      if (isImported) {
        const importedGroup = telegramGroups.find(group =>
          group.category_id === 'cat-importados' || /importados/i.test(group.name || ''));
        if (importedGroup) selectedTelegram.add(importedGroup.id);
      }
      if (isAutomotive) {
        const automotiveGroup = telegramGroups.find(group =>
          group.category_id === '91ec3fe3-138e-4506-9702-6c2f8950f0d1'
          || /auto,? moto|auto.*moto|moto.*pecas/i.test(group.name || ''));
        if (automotiveGroup) selectedTelegram.add(automotiveGroup.id);
      }
      if (isBaby) {
        const babyGroup = telegramGroups.find(group =>
          group.category_id === 'cat-bebes' || /baby|beb[eê]s.*kids/i.test(group.name || ''));
        if (babyGroup) selectedTelegram.add(babyGroup.id);
      }

      for (const groupId of selectedTelegram) {
        const group = telegramGroups.find(candidate => candidate.id === groupId);
        if (!group) continue;
        pageCandidates.push({
          offer_id: offer.id,
          group_id: group.id,
          message: message(offer),
          image_url: offer.image_url || null,
          priority: item.priority,
          idempotency_key: `radar:${offer.id}:${group.id}:${day}`,
          image_storage_key: offer.image_storage_key || null,
          platform: group.platform,
          source: offer.source,
          category_id: offer.category_id || null,
          offer_status: offer.status,
          offer_created_at: offer.created_at || null,
          title: offer.title, current_price: offer.current_price,
          original_price: offer.original_price, affiliate_url: offer.affiliate_url,
          product_url: offer.product_url || null,
          brand_name: offer.discovery_brand_name || null,
          commission_rate: offer.discovery_commission_rate ?? null,
          sales_count: offer.discovery_sales_count ?? null,
          price_history_count: offer.price_history_count || 0,
          fingerprint: offer.fingerprint || null,
          canonical_offer_id: offer.canonical_offer_id || null
        });
      }

      // Preserve the existing single-destination behavior for WhatsApp, but
      // only for a destination a deliverer can actually serve right now
      // (GROUP verified connection / CHANNEL configured+enabled).
      const whatsappSelection = selectWhatsappDestination(groups, offer, whatsappContext);
      const whatsappGroup = whatsappSelection.group;
      if (!whatsappGroup && groups.some(group => group.platform === 'WHATSAPP')) pageWhatsappSkipped++;
      if (whatsappGroup) {
        pageCandidates.push({
          offer_id: offer.id,
          group_id: whatsappGroup.id,
          message: message(offer),
          image_url: offer.image_url || null,
          priority: item.priority,
          idempotency_key: `radar:${offer.id}:${whatsappGroup.id}:${day}`,
          image_storage_key: offer.image_storage_key || null,
          platform: whatsappGroup.platform,
          source: offer.source,
          category_id: offer.category_id || null,
          offer_status: offer.status,
          offer_created_at: offer.created_at || null,
          title: offer.title, current_price: offer.current_price,
          original_price: offer.original_price, affiliate_url: offer.affiliate_url,
          product_url: offer.product_url || null,
          brand_name: offer.discovery_brand_name || null,
          commission_rate: offer.discovery_commission_rate ?? null,
          sales_count: offer.discovery_sales_count ?? null,
          price_history_count: offer.price_history_count || 0,
          fingerprint: offer.fingerprint || null,
          canonical_offer_id: offer.canonical_offer_id || null
        });
      }
    }
    return { pageCandidates, pageWhatsappSkipped, pageMediaBlocked };
  };
  for (;;) {
    const page = await evaluateMatches(accountId, options?.source || '', { ...options, offset: scanned });
    pages++;
    batchSize = page.batchSize;
    blockedMedication += page.blockedMedication || 0;
    evaluated += page.evaluated;
    scanned += page.matches.length;
    pageFull = page.matches.length >= page.batchSize;
    matches.push(...page.matches);
    const built = await buildPageCandidates(page.matches);
    candidates.push(...built.pageCandidates);
    whatsappSkippedNoDestination += built.pageWhatsappSkipped;
    mediaBlocked += built.pageMediaBlocked || 0;
    plan = planEnqueue(candidates, depthsBefore.byGroup, depthsBefore.total, queueLimits, enqueueOptions);
    if (requestedOfferId || !shouldContinueSelectionScan({
      scanned, pageFull, accepted: plan.accepted.length, headroom, maxScan,
    })) break;
  }
  const approved = matches.filter(x => x.offer.status !== 'REJECTED'
    && flowEligible(x)
    && (!requestedOfferId || x.offer.id === requestedOfferId));
  const blockedNoOfficialPrice = approved.filter(x => !x.officialPriceFresh).length;
  const selectionScan = {
    pageSize: batchSize, pages, scanned, maxScan, headroom,
    headBlocked: selectionHeadBlocked({
      scanned, pageFull, accepted: plan.accepted.length, headroom,
      blockedOrIneligible: blockedNoOfficialPrice + plan.blockedByCapacity, maxScan,
    }),
  };
  if (selectionScan.headBlocked) {
    console.warn('[selection-head-blocked] autopilot scan exhausted with headroom', JSON.stringify({
      accountId, ...selectionScan, blockedNoOfficialPrice,
      blockedByCapacity: plan.blockedByCapacity, dryRun,
    }));
  }
  // Freio real (backpressure, 2026-12-25): o produtor não enfileira além da
  // capacidade do entregador (~14/turno, pico ~670/dia). Limite de
  // profundidade por destino/total configurável (lib/queue-core.js); sem
  // limite de 5/dia, sem cooldown de 2h e sem teto diário comercial novo.
  // No modelo automático, o freio é também o corte da aprovação: só quem
  // cabe é aprovado/enfileirado, na ordem do ranking composto com
  // diversidade suave por fonte/categoria; quem não cabe fica PENDING.
  const candidateOfferIds = [...new Set(candidates.map(x => x.offer_id))];
  const officialVerifiedByOffer = new Map(candidateOfferIds.length ? (await db.query(
    "SELECT offer_id,max(verified_at) AS verified_at FROM offer_price_history WHERE account_id=$1 AND offer_id=ANY($2::text[]) AND source_type='OFFICIAL_API' AND verified_at IS NOT NULL GROUP BY offer_id",
    [accountId, candidateOfferIds]
  )).rows.map(row => [row.offer_id, row.verified_at]) : []);
  for (const candidate of candidates) {
    candidate.tier = candidateTier(
      { offerStatus: candidate.offer_status, officialVerifiedAt: officialVerifiedByOffer.get(candidate.offer_id) },
    );
    candidate.offerCreatedAt = candidate.offer_created_at;
  }
  plan = planEnqueue(candidates, depthsBefore.byGroup, depthsBefore.total, queueLimits, enqueueOptions);
  if (plan.blockedByCapacity) {
    console.warn('[queue-backpressure] autopilot blocked by capacity', JSON.stringify({
      accountId, blockedByCapacity: plan.blockedByCapacity, byReason: plan.byReason,
      limits: queueLimits, totalDepthBefore: depthsBefore.total, dryRun,
    }));
  }
  const payload = plan.accepted.map(({offer_id,group_id,message,image_url,priority,idempotency_key,image_storage_key,tier,offer_created_at}) =>
    ({offer_id,group_id,message,image_url,priority,idempotency_key,image_storage_key,tier,offer_created_at:offer_created_at||null,eligibility_policy_version:'master_v1'}));
  let inserted = [];
  let autoApproved = 0;
  const wouldAutoApprove = planAutoApproval(plan.accepted).length;
  if (dryRun) {
    if (payload.length) {
      const preview = await db.query(`
        SELECT x.offer_id,x.group_id
        FROM jsonb_to_recordset($1::jsonb) AS x(offer_id text,group_id text,message text,image_url text,priority integer,idempotency_key text,image_storage_key text,tier integer,offer_created_at timestamptz,eligibility_policy_version text)
        JOIN promo_groups g ON g.id=x.group_id AND g.account_id=$2 AND g.status='ACTIVE'
        WHERE NOT EXISTS(SELECT 1 FROM publications p WHERE p.account_id=$2 AND p.offer_id=x.offer_id AND p.group_id=x.group_id)
          AND EXISTS(SELECT 1 FROM accounts a WHERE a.id=$2 AND a.status='ACTIVE')
      `, [JSON.stringify(payload), accountId]);
      inserted = preview.rows || [];
    }
  } else if (payload.length) {
    // Guarda atômica: profundidade recalculada dentro da transação (conta
    // travada) com row_number por destino/total — corrida entre produtores
    // não fura o limite.
    const autoApprove = planAutoApproval(plan.accepted);
    const transaction = await transactionWithBackoff([
      {sql:'SELECT id FROM accounts WHERE id=$1 FOR UPDATE',params:[accountId]},
      // Aprovação automática por ranking (modelo automático): só ofertas
      // aceitas pelo freio, ainda não aprovadas, com preço oficial ≤24h
      // batendo com o preço atual re-checado dentro da transação.
      // REJECTED/PROVIDER_RESTRICTED/DUPLICATE_MERGED nunca são aprovadas.
      {sql:`
        UPDATE offers o SET status='APPROVED',
          classification_reason=CASE WHEN COALESCE(o.classification_reason,'') LIKE '%${AUTO_APPROVAL_MARKER}%' THEN o.classification_reason
            ELSE COALESCE(NULLIF(o.classification_reason,'')||'; ','')||'${AUTO_APPROVAL_MARKER}:priority='||x.priority::text END,
          updated_at=now()
        FROM jsonb_to_recordset($1::jsonb) AS x(id text,priority integer)
        WHERE o.id=x.id AND o.account_id=$2
          AND o.status IN ('PENDING','NEEDS_REVIEW','READY','ARCHIVED')
          AND COALESCE(o.validation_status,'')<>'REJECTED'
          AND EXISTS(SELECT 1 FROM offer_price_history ph WHERE ph.account_id=o.account_id AND ph.offer_id=o.id
            AND ph.source_type='OFFICIAL_API' AND ph.verified_at IS NOT NULL
            AND ph.verified_at>=now()-interval '24 hours' AND ph.verified_at<=now() AND ph.price=o.current_price
            AND ph.original_price IS NOT DISTINCT FROM o.original_price
            AND ph.verified_at=(SELECT MAX(ph2.verified_at) FROM offer_price_history ph2 WHERE ph2.account_id=ph.account_id AND ph2.offer_id=ph.offer_id AND ph2.source_type='OFFICIAL_API'))
        RETURNING o.id
      `,params:[JSON.stringify(autoApprove),accountId]},
      {sql:`
        WITH depths AS (
          SELECT group_id,count(*)::int AS depth FROM publications
          WHERE account_id=$2 AND status IN ('READY','RETRY','SCHEDULED','DISPATCHING')
          GROUP BY group_id
        ), total AS (
          SELECT COALESCE(sum(depth),0)::int AS depth FROM depths
        ), ranked AS (
          SELECT x.*,
            row_number() OVER (PARTITION BY x.group_id ORDER BY x.tier ASC,x.priority DESC,x.offer_created_at ASC NULLS LAST) AS rn_group,
            row_number() OVER (ORDER BY x.tier ASC,x.priority DESC,x.offer_created_at ASC NULLS LAST) AS rn_total
          FROM jsonb_to_recordset($1::jsonb) AS x(offer_id text,group_id text,message text,image_url text,priority integer,idempotency_key text,image_storage_key text,tier integer,offer_created_at timestamptz,eligibility_policy_version text)
        )
        INSERT INTO publications(id,account_id,offer_id,group_id,status,message,image_url,mode,priority,idempotency_key,image_storage_key,eligibility_policy_version)
        SELECT gen_random_uuid()::text,$2,r.offer_id,r.group_id,'READY',r.message,r.image_url,'SMART',r.priority,r.idempotency_key,r.image_storage_key,r.eligibility_policy_version
        FROM ranked r
        JOIN promo_groups g ON g.id=r.group_id AND g.account_id=$2 AND g.status='ACTIVE'
        LEFT JOIN depths d ON d.group_id=r.group_id
        CROSS JOIN total t
        WHERE EXISTS(SELECT 1 FROM accounts a WHERE a.id=$2 AND a.status='ACTIVE')
          AND EXISTS(SELECT 1 FROM offers ao WHERE ao.id=r.offer_id AND ao.account_id=$2 AND ao.status IN ('APPROVED','PUBLISHED'))
          AND NOT EXISTS(SELECT 1 FROM publications p WHERE p.account_id=$2 AND p.offer_id=r.offer_id AND p.group_id=r.group_id)
          AND COALESCE(d.depth,0)+r.rn_group<=$3
          AND t.depth+r.rn_total<=$4
        ON CONFLICT DO NOTHING
        RETURNING id,offer_id,group_id
      `,params:[JSON.stringify(payload),accountId,queueLimits.perDestination,queueLimits.total]},
      // Corrida do freio: aprovação sem publicação inserida volta a PENDING
      // para reranquear, em vez de APPROVED órfã fora do plano.
      {sql:`UPDATE offers o SET status='PENDING',updated_at=now()
        FROM jsonb_to_recordset($1::jsonb) AS x(id text,priority integer)
        WHERE o.id=x.id AND o.account_id=$2 AND o.status='APPROVED'
          AND COALESCE(o.classification_reason,'') LIKE '%${AUTO_APPROVAL_MARKER}%'
          AND NOT EXISTS(SELECT 1 FROM publications p WHERE p.account_id=o.account_id AND p.offer_id=o.id)
        RETURNING o.id`,params:[JSON.stringify(autoApprove),accountId]}
    ]);
    inserted = transaction.results[2].rows || [];
    autoApproved = Math.max(0,(transaction.results[1].rows || []).length-(transaction.results[3].rows || []).length);
  }
  if (mediaBlocked && !dryRun) {
    await recordPolicyDecision(db, accountId,
      { allowed: true, code: 'MEDIA_TEXT_FALLBACK_' + mediaBlocked, entry: 'automatic', pilotMode: pilot.mode, dayKey: day }, {});
  }
  const count = dryRun ? inserted.length : inserted.length;
  const insertedKeys = new Set(inserted.map(x=>x.offer_id+'|'+x.group_id));
  const telegramQueued = candidates.filter(x=>x.platform==='TELEGRAM'&&insertedKeys.has(x.offer_id+'|'+x.group_id)).length;
  const whatsappQueued = candidates.filter(x=>x.platform==='WHATSAPP'&&insertedKeys.has(x.offer_id+'|'+x.group_id)).length;
  const queued = dryRun ? count : inserted.length;
  // Não marcar a oferta como READY ao enfileirar (apagaria a aprovação).
  // Quem coube no freio já virou APPROVED na transação acima; quem não
  // coube ou não tinha preço oficial fresco segue PENDING reranqueando.
  // One named wake-up per account/batch (never one-shot per product); the hourly cron remains the safety net.
  // Modo piloto (Frente A): nunca armar em ~1s com next_turn_at vencido —
  // o armamento respeita o espaçamento mínimo configurado (padrão 15 min)
  // e o turno entrega no máximo o teto do piloto. Dry-run não arma.
  let pilotArm = null;
  if (telegramQueued && !dryRun) {
    await db.query('INSERT INTO publication_scheduler_settings(account_id) VALUES($1) ON CONFLICT(account_id) DO NOTHING',[accountId]);
    const next=(await db.query("SELECT MIN(next_turn_at) AS next_at FROM publication_scheduler_settings WHERE enabled=true")).rows[0]?.next_at;
    pilotArm = planPilotArm({ now: new Date(), nextTurnAt: next || null, pilot });
    if (pilotArm.arm && pilotArm.armAt) {
      try { await scheduler.at(pilotArm.armAt,'/api/jobs/telegram',{name:'publication-scheduler-master'}); }
      catch(error) { console.error('publication scheduler arm failed',String(error?.code||error?.name||'ERROR').slice(0,60)); }
    }
  }
  return {
    dryRun,published:0,queued:dryRun?0:queued,wouldQueue:dryRun?queued:0,
    evaluated,telegramQueued:dryRun?0:telegramQueued,wouldTelegramQueue:dryRun?telegramQueued:0,
    whatsappQueued:dryRun?0:whatsappQueued,wouldWhatsappQueue:dryRun?whatsappQueued:0,
    blockedAffiliate:0,blockedPrice:blockedNoOfficialPrice,blockedNoOfficialPrice,blockedMedication,blockedDuplicate:0,
    autoApproved:dryRun?0:autoApproved,wouldAutoApprove:dryRun?wouldAutoApprove:0,
    whatsappSkippedNoDestination, blockedMedia: 0, mediaTextFallback: mediaBlocked,
    policyGate: { entry: 'automatic', pilotMode: pilot.mode, maxPerTurn: pilot.maxPerTurn, maxPerDestinationDay: pilot.maxPerDestinationDay, dayKey: day, mediaBlocked },
    whatsappPilot:{open:whatsappContext.pilotOpen,allowedDestinations:whatsappContext.pilotDestinationIds.length,channelEnabled:whatsappContext.channelEnabled},
    pilot:{mode:pilot.mode,maxPerTurn:pilot.maxPerTurn,maxPerDestinationDay:pilot.maxPerDestinationDay,
      minArmDelayMinutes:pilot.minArmDelayMinutes,
      armAt:pilotArm?.armAt?pilotArm.armAt.toISOString():null,armReason:pilotArm?.reason||null},
    selectionModel:'AUTO_RANKING_V1',selectionScan,
    queueBackpressure:{enabled:true,batchSize,maxBatchSize:SELECTION_PAGE_SIZE,limits:queueLimits,scanned:selectionScan.scanned,pages:selectionScan.pages,headBlocked:selectionScan.headBlocked,
      totalDepthBefore:depthsBefore.total,depthsBefore:depthsBefore.byGroup,
      accepted:plan.accepted.length,inserted:inserted.length,
      blockedByCapacity:plan.blockedByCapacity+Math.max(0,plan.accepted.length-inserted.length-(dryRun?0:0)),
      blockedDuplicates:plan.blockedDuplicates,blockedCanonicalDuplicates:plan.blockedCanonicalDuplicates,canonicalDuplicateGroups:plan.canonicalDuplicateGroups.length,byReason:plan.byReason},
    results:{eligibleOffers:approved.length,approvedOffers:approved.filter(item=>item.offer.status==='APPROVED').length,candidates:candidates.length,inserted:queued,bySource:Object.fromEntries([...new Set(approved.map(x=>x.offer.source))].map(source=>[source,approved.filter(x=>x.offer.source===source).length]))}
  };
}