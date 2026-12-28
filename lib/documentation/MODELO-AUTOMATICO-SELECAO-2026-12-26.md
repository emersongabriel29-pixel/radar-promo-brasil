# Modelo automático de seleção e envio — decisão de Emerson (2026-12-26)

> **Faixa de superado (28/12/2026):** Modelo automático vigente; pesos de ranking e comissão 5% deste documento foram superados em 27/12 (comissão só desempate, renormalização, mais vendidas primeiro — RANKING-*-2026-12-27.md).

## Decisão

Emerson corrigiu o modelo em 2026-12-26: o Radar Promo Brasil é de **envio
automático, sem avaliação/aprovação humana**. A única avaliação é na saída
da API: o sistema colhe as melhores ofertas por mais vendidos, melhores
ofertas/desconto e outras métricas. Isso **revoga a trava de aprovação
humana da Fase 1 (25/12/2026)** e restaura a Regra Master. Humano vira
override, não etapa.

Nada foi religado nesta mudança: coleta/publicação continuam desligadas
(crons ativos só snapshot de preços e expiração 48h). Religar é decisão
separada de Emerson.

## Como funciona agora

1. **Elegibilidade factual (inalterada):** `canEnterOfferFlow` — título,
   preço > 0, link de afiliado HTTPS; fora medicamento (exceção de
   segurança/legal), duplicado fundido, `REJECTED` (rejeição manual é
   override respeitado, nunca reaprovada), `PROVIDER_RESTRICTED`.
   Sem score/desconto/comissão/avaliação mínimos, sem limite diário
   comercial, sem cooldown comercial, sem filtro de categoria/+18.
2. **Preço oficial ≤24h (inalterado):** só entra na fila oferta com
   `offer_price_history` `OFFICIAL_API` verificado há ≤24h batendo com o
   preço atual (e original, quando houver). Snapshot diário não conta.
   Sem isso, a oferta fica `PENDING`, reranqueia no ciclo seguinte após
   revalidação e **expira em 48h** sem revalidação (regra mantida).
   Oferta `ARCHIVED` revalidada (≤24h, preço batendo) volta pelo ranking.
3. **Ranking composto decide a entrada:** `lib/publication-priority.js`
   (antes só reranqueava a saída no claim Telegram) agora ordena
   `evaluateMatches`/`enqueueMatches` em `lib/autopilot.js`:
   radar_score 25% + rating 20% + vendas 12% (log, teto 100 mil) +
   desconto 12% + histórico de preço 10% + loja oficial 10% + comissão
   5% + Choice 3% + origem BR 2% + marca 1%. Desempate: preço oficial
   mais recente, depois oferta mais recente. A prioridade gravada na
   publicação é esse ranking (0–100), não mais só o radar_score.
   Métricas de vendas/rating/comissão existem de verdade em Shopee e
   AliExpress; ausência de dado é neutra no ranking (rating 55, comissão
   40, vendas 0), conforme já codificado.
4. **Aprovação automática = caber no freio:** a cada ciclo, só as
   melhores até preencher a profundidade livre (freio existente:
   **56/destino, 672 total**, guarda atômica na transação) viram
   `APPROVED` com marcador `AUTO_APPROVED_RANKING_V1:priority=<n>` em
   `classification_reason`, na mesma transação do INSERT da publicação
   (que só insere oferta `APPROVED`/`PUBLISHED`). Quem não cabe fica
   `PENDING` e reranqueia; não é rejeitado. Não existe mais tier
   "aguardando humano" (`lib/queue-core.js`).
5. **Diversidade/rotação mantidas:** diversidade suave por destino no
   freio (nenhuma fonte/categoria ocupa mais da metade da profundidade
   na primeira passagem; segunda passagem preenche — nunca bloqueia),
   diversidade na coleta AliExpress, rotação de ordenação Shopee
   (vendas/comissão) e rotação de fonte no job Telegram.
6. **Teto de IA R$ 0 mantido:** seleção 100% determinística (SQL/regras),
   copy por template; nenhuma chamada paga entra no caminho.
7. **Override humano:** PUT autenticado em `api/data.js` continua
   aprovando/rejeitando; classificação `REVIEW` sem categoria não
   bloqueia mais a aprovação. Enfileiramento manual continua exigindo
   oferta aprovada + preço oficial ≤24h.
8. **Gate de entrega intacto:** `lib/delivery.js` continua exigindo
   `APPROVED`/`PUBLISHED` + preço oficial ≤24h para todas as políticas;
   o que mudou é quem produz `APPROVED` (ranking, não humano).

## Gates removidos por contrariarem a Regra Master

- Desconto <10% → revisão humana no `api/jobs/aliexpress-review.js`.
- Marcadores `AUTO_VALIDATED_AWAITING_HUMAN_APPROVAL` (AliExpress review e
  extension-autopublish) → `AUTO_VALIDATED`.
- Defaults legados score 85/desconto 15% em `api/radar/autopilot.js`
  (agora 0/0; campos seguem informativos) e texto equivalente no README
  (score 85, desconto 15%, 5/dia, cooldown 120 removidos).
- Social: `min_score=70` como gate e `require_approval=true` como padrão
  removidos (`lib/social-autopilot.js`, `api/social/autopilot.js`);
  claim social mantém aprovado + preço oficial ≤24h.
- Exigência `validation_status='VALIDATED'` só para AliExpress no
  autopilot removida (validação técnica não é gate de elegibilidade).

## Fase E (canais) aplicada junto, sem envio

- Telegram: erro permanente de destino (400 chat not found, 403 bot
  bloqueado/removido) → publicação `FAILED` com motivo
  `BLOCKED_ROUTING_*`, **sem** incrementar `failure_count` do bot
  (`lib/telegram-core.js`, `api/jobs/telegram.js`); transitório/429
  mantém `RETRY` com backoff/`retry_after`.
- Telegram: teto de tentativas `attempts>=5` → `FAILED`
  (`MAX_ATTEMPTS_EXHAUSTED`), sem recircular para sempre.
- Telegram: truncamento seguro de HTML (caption 1024/texto 4096) sem
  partir tag/entidade, fechando `<b>`/`<s>` (`truncateTelegramHtml`);
  erro de foto preserva status/código como o `sendMessage`.
- Tracking de clique `/api/r/<id>` já estava corrigido na Fase D.
- **WhatsApp continua sem destino válido** (0 conexões/números, grupos
  `PAUSED` sem `external_id`): bloqueio registrado, depende de decisão +
  número/canal de Emerson. Nenhuma correção de código resolve.
- Pendências de cadastro da Fase E não executadas por dependerem de
  decisão/dado de Emerson: destino "Ofertas" como `CHANNEL`, schedules
  recorrentes parados, Pet ativo, SubIDs por destino, janela/intervalo
  das filas no religamento, conferência das 4 `WAITING_CONFIRMATION`.

## Pendência registrada (sem número inventado)

Teto operacional diário de publicações por destino: **não criado**. O
único limite vigente é o freio de profundidade existente (56/672). Se
Emerson quiser um teto diário, é parâmetro dele, a definir antes do
religamento.

## Arquivos e testes

Código: `lib/auto-selection.js` (novo), `lib/autopilot.js`,
`lib/queue-core.js`, `lib/delivery.js` (comentário), `lib/ingestion.js`
(comentário), `lib/offer-flow-policy.js`, `lib/offer-expiry-core.js`,
`lib/social-autopilot.js`, `lib/telegram.js`, `lib/telegram-core.js`,
`api/jobs/aliexpress-review.js`, `api/jobs/extension-autopublish.js`,
`api/jobs/shopee.js` (comentário), `api/jobs/telegram.js`,
`api/radar/autopilot.js`, `api/social/autopilot.js`, `api/data.js`,
`README.md`. Sem migração nova, sem apagar dados.

Testes: `tests/modelo-automatico-selecao.test.mjs` (substitui
`tests/no-auto-approval-fase1.test.mjs`), atualizados
`tests/delivery-master-v1-gate.test.mjs`,
`tests/social-autopilot-gate-fase1.test.mjs`,
`tests/queue-fila-timeout-freio-alerta.test.mjs`,
`tests/automation.test.mjs`. Gate sem piorar o baseline (332/336, 4
pré-existentes).

Rollback: reverter o commit desta mudança nos dois ambientes
(GitHub + Hatchable) conferindo hashes; ofertas aprovadas
automaticamente com o marcador podem voltar a `PENDING` por UPDATE
registrado, se Emerson decidir.
