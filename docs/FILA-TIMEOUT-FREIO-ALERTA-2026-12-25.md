# Fila de publicações: timeout, freio e alerta — 25/12/2026

> **Faixa de superado (28/12/2026):** Freio 56/672 vigente; aprovação humana/Fase 1 deste documento foi revogada em 26/12 pelo modelo automático.

Ordem de Emerson às 21:48: "Corrige a fila: timeout, freio e alerta".
Fonte de verdade da tarefa: GitHub `main` `69359c5` = Hatchable v687
(regra das 48h), conferidos antes da edição. Coleta/publicação seguem
desligadas; só snapshot diário de preços e expiração horária de 48h ativos.
Nada publicado, nenhuma mensagem enviada, nenhum gasto, nenhum DELETE.

## Causa

Produtor ~1.350 publicações/dia potenciais contra entregador Telegram
~670/dia (14/turno). O scheduler morreu ~04–08/11 com timeout de banco
(SQLSTATE 57014) no estágio `candidates`: a consulta ordenava a fila
elegível inteira com joins pesados (lateral de descoberta, anti-duplicidade
AliExpress com `regexp_replace` por linha) e o `DISTINCT` de fontes varria
tudo — quanto maior o backlog, mais lenta a consulta que deveria drená-lo.
Sem watchdog, sem expiração (resolvida pela regra das 48h) e com
`queueBackpressure` decorativo (`blockedByCapacity: 0` fixo).

## 1. Timeout — consulta de candidatos/claim em janela limitada

- `api/jobs/telegram.js`: janela limitada (`window_rows`, 8× o lote, teto
  1.000) ordenada por prioridade/idade via índice parcial novo; fontes
  disponíveis e IDs elegíveis só dentro da janela, com as travas da Fase 1
  (aprovação humana + preço oficial ≤24h) intactas; detalhes pesados
  (categoria, descoberta, anti-duplicidade AliExpress) só para os IDs
  selecionados, reranqueados pela prioridade completa. Item fora da janela
  entra nos próximos turnos; vencido sai pela expiração de 48h.
- Claim em lote com `FOR UPDATE SKIP LOCKED` (idempotente, não espera lock
  de outro turno), token de despacho e rechecagem de elegibilidade mantidos.
- `lib/autopilot.js`: `previouslyQueuedOffers` limitado às ofertas do lote
  (antes `DISTINCT` da tabela inteira); `evaluateMatches` sem `SELECT *` e
  com oferta aprovada/mais recente primeiro (antes a mais antiga, que
  enfileirava vencida na frente).
- Migration `071_queue_timeout_backpressure_watchdog.sql`: só 4 índices
  parciais (sem tabela nova — Free limita 50 tabelas, projeto tem 68):
  `idx_publications_queue_claim`, `idx_publications_queue_oldest`,
  `idx_publications_offer_group`,
  `idx_publications_account_published_confirmed`. Índices existentes foram
  conferidos no schema ao vivo antes (nenhum dos quatro existia).

## 2. Freio — backpressure real por profundidade

Núcleo puro `lib/queue-core.js` + acesso `lib/queue-health.js`. O produtor
não enfileira além da capacidade do entregador. **Sem limite arbitrário de
5/dia e sem cooldown de 2h** (proibidos): o freio é profundidade da fila
(`READY/RETRY/SCHEDULED/DISPATCHING`), não ritmo comercial — alinhado à
Regra Master (capacidade real da hospedagem controla o ritmo, não a
elegibilidade; oferta bloqueada não é descartada, aguarda fora da fila e
volta a ser candidata quando houver espaço, respeitando a regra das 48h).

| Config (hatchable.toml) | Padrão | Derivação |
|---|---:|---|
| `radar_queue_max_depth_per_destination` | 56 | 4 turnos × ~14 entregas |
| `radar_queue_max_depth_total` | 672 | ~1 dia do pico observado (~670/dia); preço oficial vale 24h, oferta expira em 48h |
| `radar_queue_watchdog_stall_minutes` | 120 | 2 turnos horários perdidos |

- Autopilot: plano (`planEnqueue`) prioriza oferta válida mais recente
  (tier 0: aprovada por humano + preço oficial `OFFICIAL_API` ≤24h; tier 1:
  aprovada sem preço fresco; tier 2: aguardando revisão), depois prioridade
  e recência; inserção com guarda atômica na transação (profundidade
  recalculada + `row_number` por destino/total, conta travada) — corrida
  entre produtores não fura o limite. Bloqueados voltam em
  `queueBackpressure` real (`blockedByCapacity`, `byReason`, limites,
  profundidades) e em log `[queue-backpressure]`.
- Demais enfileiradores: publicação manual (`api/data.js`) responde 429 com
  motivo quando cheia; lote (`api/batches.js`) enfileira só até a
  capacidade e reporta `blockedByCapacity`; recorrência
  (`lib/recurrences.js`) tem guarda de profundidade no INSERT e registra a
  ocorrência pulada em `last_error` + log.

## 3. Alerta — watchdog visível, sem mensagem externa

- `GET /api/readiness` ganha `queueHealth`: estado (`IDLE`/`HEALTHY`/
  `ALERT`), motivos, profundidade elegível (janela limitada dos mais
  antigos, mesmas travas da Fase 1), idade do elegível mais antigo, última
  entrega confirmada, profundidade por destino, limites e estado do
  entregador (scheduler habilitado, último/próximo turno, último resultado).
- Watchdog roda no cron horário já ativo de expiração 48h
  (`/api/jobs/offer-expiry-48h`, sem cron novo e sem religar entrega) e ao
  fim do scheduler Telegram: `ALERT` em log quando há elegível parado além
  de `radar_queue_watchdog_stall_minutes` sem entrega confirmada (motivos
  `ELIGIBLE_QUEUE_STALLED`, `SCHEDULER_DISABLED_WITH_ELIGIBLE_QUEUE`,
  `NO_CONFIRMED_DELIVERY`). Sem envio Telegram/WhatsApp.
- Fila vazia/sem elegíveis (estado atual) = `IDLE`, sem alerta falso, mesmo
  com última entrega antiga.

## Mantido intacto

Travas da Fase 1 (aprovação humana + preço oficial ≤24h, sem
auto-aprovação), regra das 48h, teto de IA R$ 0, crons de coleta/entrega
desligados (só snapshot + expiração), histórico sem DELETE.

## Testes

`tests/queue-fila-timeout-freio-alerta.test.mjs` (12): limites derivados da
capacidade, freio por destino/total com motivo, priorização da válida mais
recente, tier, idempotência/deduplicação, claim simulado em fila de 50 mil
(janela limitada, lote e determinismo), alerta (parado alerta, vazio não,
recente não), contratos de SQL/código, migration só-índices e crons ativos.
Suíte completa e build registrados no relatório da tarefa
(`radar-promo-fila-timeout-freio-alerta-2026-12-25.md`).

## Rollback

Reverter o commit restaura o comportamento anterior; os 4 índices podem
permanecer (inofensivos) ou ser removidos com `DROP INDEX IF EXISTS`.
Configs novas com padrão seguro: remover as chaves volta aos padrões do
código. Nenhum dado foi alterado por esta mudança além dos índices.

## O que ainda falta para religar com segurança

Dimensionar coleta × revisão humana (aprovação + revalidação oficial ≤24h
dentro da janela de 48h), validar entrega Telegram ponta a ponta com
publicação autorizada, WhatsApp segue sem destino válido, e decidir o
ritmo de coleta para caber em ~670 entregas/dia com o freio atuando.
