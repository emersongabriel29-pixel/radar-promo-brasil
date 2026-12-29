# Bloqueadores J2, J6 e J10 — 27/12/2026

Base: clone local `5013952`, Hatchable v718 informado. Só edição local +
testes: sem commit/push/deploy nesta tarefa, sem religar coleta/publicação,
sem envio real, sem IA paga, nenhuma função removida. Frentes J4/J5/J7/J8 em
paralelo no mesmo clone (`api/public/*`, manual WhatsApp, `scheduler.now`,
e2e fora desta frente).

## J2 — corte de 200 com cabeça travada + PENDING sem envelhecimento

Antes: `evaluateMatches` lia uma página de 200 ordenada por ranking +
verificação/criação recentes. 200 primeiros inelegíveis (sem preço oficial
fresco) ou roteados só para destino cheio escondiam a oferta válida
seguinte; PENDING velho perdia sempre para fresca até expirar (starvation
confirmado na auditoria J2–J10).

Agora (`lib/auto-selection.js`, `lib/autopilot.js`):

- **Varredura com backfill por destino**: `enqueueMatches` pagina além do
  corte (`LIMIT 200 OFFSET n`, mesma ordenação) enquanto houver vaga no
  freio total não preenchida e página cheia, até o teto de varredura de
  1.000 candidatos/ciclo (`options.maxScan`, máx. 2.000) — proteção de
  quota da hospedagem, não elegibilidade. Destino cheio pula dentro do
  plano (`planEnqueue`) e a varredura continua buscando candidato para
  destino com vaga. Oferta pedida manualmente (`requestedOfferId`) segue
  em página única.
- **Aging do PENDING**: prioridade efetiva = ranking composto + bônus de
  espera de `PENDING`/`NEEDS_REVIEW` (+0,625 ponto/hora desde a criação,
  teto +30 nas 48h), idêntico em SQL (`pendingAgingBonusSql`) e JS
  (`effectiveSelectionPriority`). Desempate passa a ser oferta mais antiga
  (antes: mais recente), inclusive na guarda atômica de inserção. Nenhum
  limiar comercial novo: ninguém é rejeitado pelo bônus, ele só ordena.
  PENDING de prioridade 70 alcança 95 em 40h e 100 nas 48h.
- **Alerta de cabeça travada**: se a varredura esgota o teto com vaga no
  freio e bloqueado/inelegível na frente, retorno traz
  `selectionScan.headBlocked=true` (+ `scanned/pages/maxScan/headroom`) e
  log `[selection-head-blocked]`, nunca silêncio.

## J6 — expiração de 48h na leitura + rechecagem no disparo

Antes: só o cron do minuto 23 arquivava; entre vencimento e cron, oferta
>48h sem revalidação aparecia em catálogo/fila e ocupava a cabeça do
seletor. Feed público já exigia preço oficial ≤24h.

Agora (`lib/offer-expiry-core.js`: `isOfferVisible48h`, `notExpired48hSql`):

- Filtro de leitura com a mesma referência do cron (última revalidação
  `OFFICIAL_API` ou `created_at`; snapshot não renova): **47h59 visível,
  48h00 oculta, 48h30 oculta**. Aplicado em: seletor do autopilot,
  feed/catálogo público (`lib/public-offers-feed.js`, além do ≤24h),
  oportunidades (`api/radar/opportunities.js`), diagnóstico EVALUATE
  (`api/radar/autopilot.js`) e painel (`api/data.js`: ofertas ativas
  vencidas e publicações PROMOTION ativas de oferta vencida somem da
  leitura; `ARCHIVED`, histórico publicado e mensagem manual continuam
  visíveis — nenhuma função removida). Claim da fila já exigia ≤24h.
- **Rechecagem no disparo (DISPATCHING entregar velha) preparada atrás de
  configuração, padrão que não muda o modelo**: config
  `radar_dispatch_recheck_stale` = `off` (padrão; comportamento atual,
  nenhuma consulta extra), `observe` (envia e registra
  `[dispatch-recheck] would defer`) ou `block` (não envia item com preço
  oficial >24h ou vencido nas 48h; volta a `RETRY` em 1h sem gastar
  tentativa, aguardando revalidação; expiração de 48h cancela se nunca
  revalidar). Fiação no entregador Telegram (`api/jobs/telegram.js`),
  núcleo puro `planDispatchRecheck`. Mensagem sem oferta nunca bloqueia;
  mensagem manual vinculada a oferta vencida bloquearia em `block`.
- **Decisão exata pendente de Emerson**: ligar `observe` ou `block` (ou
  manter `off` = entregar velha se cruzar a fronteira entre claim e
  envio); em `block`, confirmar RETRY aguardando revalidação × cancelar
  de vez; e se a mesma rechecagem vale para o entregador WhatsApp quando
  houver destino (não fiado nesta frente).

## J10 — prontidão: contato de incidentes e segredo do webhook (só leitura)

- `security` (contato de incidentes): `account_security_settings.incident_email`
  da conta; prontidão é só `Boolean(email)` em `api/readiness.js` — o valor
  não vai na resposta do readiness. Cadastro em Segurança
  (`api/growth.js`, entidade `security`) valida formato de e-mail; vazio
  limpa o contato. Ressalva: readiness não revalida formato, só presença.
- `telegramIngestion`: exige bot Telegram `ACTIVE` **e** segredo do
  projeto `TELEGRAM_WEBHOOK_SECRET` (config Hatchable, declarado opcional
  em `hatchable.toml`) casando `^[A-Za-z0-9_-]{32,256}$`. O valor é lido
  só no servidor (`config.get`) e nunca retornado/logado; a resposta traz
  apenas status/detalhe ("configurado" × "ausente ou inválido").
- Dá para confirmar presença sem expor valor: `GET /api/readiness`
  (member) e os itens `security`/`telegramIngestion`. Presença ≠ webhook
  registrado no Telegram: registrar é `POST /api/telegram/webhook-setup`
  (member, envia `setWebhook` — não executado nesta tarefa). Divergência
  menor: `api/telegram/incoming.js` aceita segredo com ≥32 caracteres de
  qualquer alfabeto, enquanto readiness/webhook-setup exigem 32–256 no
  alfabeto restrito; segredo fora do padrão aparece "inválido" no
  readiness mas funcionaria no recebimento.

## Testes

`tests/bloqueadores-j2-j6-j10.test.mjs` (novo): 200 inelegíveis não
bloqueiam a válida seguinte; cabeça só para destino cheio não bloqueia
destino livre; teto/alerta de varredura; PENDING velho vence fresca antes
das 48h e no freio; fronteira de leitura 47h59/48h00/48h30; rechecagem
off/observe/block; contrato J10 sem exposição. Focados + vizinhos
(queue, frente A, feed, telegram, retenção, master flow) verdes;
`npm run build` ok. E2E não rodado (fora da frente).

Rollback: reverter o diff desta frente nos dois ambientes conferindo
hashes; config `radar_dispatch_recheck_stale` ausente/`off` mantém o
comportamento anterior mesmo sem rollback do código.

## J10 fechado — divergências de validação (frente 2, 2026-12-29)

Aprovado por Emerson em 2026-12-29 ("Faça tudo"), portal 100% primeiro,
sem religar coleta/publicação e sem envio. Base conferida idêntica nos
dois lados antes de editar (GitHub main `6bbf74f8` = Hatchable v737;
`api/readiness.js`, `api/telegram/incoming.js` e este documento com
sha256 idêntico GitHub↔Hatchable).

- Núcleo puro novo `lib/readiness-validation-core.js`:
  `isValidTelegramWebhookSecret` (`^[A-Za-z0-9_-]{32,256}$`, o critério
  que readiness e webhook-setup já usavam), `isValidIncidentEmail`
  (mesmo formato do cadastro em Segurança, `api/growth.js`) e
  `incidentContactState` (READY/MISSING/INVALID_FORMAT, sem expor o
  e-mail).
- `api/telegram/incoming.js` passa a exigir o mesmo critério do
  readiness: antes aceitava >= 32 caracteres de qualquer alfabeto, então
  segredo fora do padrão aparecia "inválido" no readiness e funcionaria
  no recebimento. Sem risco para o segredo atual: o readiness ao vivo em
  2026-12-29 já mostrava `telegramIngestion` READY, ou seja, o segredo
  vigente já casa o padrão restrito (só o booleano foi lido, nenhum valor
  tocado ou exposto).
- `api/readiness.js`: contato de incidentes não conta mais pronto só
  pela presença; revalida o formato e nomeia `INVALID_FORMAT` como
  "formato inválido" (distinto de ausente). Ao vivo em 2026-12-29 o item
  `security` estava READY antes da mudança; a prova pós-deploy é ele
  continuar READY.
- Teste `tests/readiness-validation.test.mjs` (só no GitHub, como os
  testes das frentes anteriores): fronteiras 31/32/256/257, alfabeto
  fora do padrão, formato de e-mail e fiação dos dois arquivos.
- O que isto NÃO fecha do P0-3: contato/webhook ponta a ponta com envio
  real continua proibido nesta etapa (religar só no 100%, com ordem nova
  dele); registrar o webhook no Telegram (`setWebhook`) também não foi
  executado. Fecha só a consistência da validação.
