# Radar — bloqueadores J4 e J5 (2026-12-27)

Base: clone local `5013952` (Hatchable v718 informado, não reverificado nesta
tarefa). Somente edição local + testes: sem commit/push/deploy, sem religar
coleta/publicação, sem envio real, sem IA paga, nenhuma função removida.
Frontend do site público é o repo separado `radar-promo-blog` (não está
neste clone); aqui foi corrigido o contrato da API que ele consome.

## J4 — vazio honesto sob 429/falha (feed site/app)

Antes: `lib/public-offers-feed.js` (app-feed) e `api/public/offers-feed.js`
(token) não tratavam erro do banco/provedor — sob 429 o site mostrava
0 ofertas, indistinguível de catálogo vazio de verdade.

Contrato novo (aditivo; `contractVersion` do app-feed segue 5, legado
Supabase segue 4):

- Sucesso com ofertas: 200 `status:"live"`. Zero de verdade: 200
  `status:"empty"`, `total:0` (como antes).
- Falha/429 sem cache bom: **503** `status:"unavailable"`,
  `code:"FEED_RATE_LIMITED"` (429/cota) ou `"FEED_UNAVAILABLE"` (demais),
  **`total:null`** (desconhecido — zero mentiria catálogo vazio),
  `offers:[]`, `retryAfterSeconds` (piso 5s, teto 3600s, default 60s),
  header `Retry-After`, `Cache-Control: no-store`. Detalhe interno do erro
  nunca vaza no corpo.
- Último catálogo bom em memória da instância (por assinatura de consulta,
  teto 5 min = ttl das URLs de imagem assinadas e bem dentro do preço
  oficial ≤24h): servido 200 `status:"stale"`, `stale:true`,
  `code:"FEED_STALE_CACHE"`, `generatedAt` original + `servedAt` +
  `retryAfterSeconds`. Sem cache ou cache vencido: 503 acima. Cache some
  no restart — volta a ser 503 honesto, sem inventar.
- Sucesso ganha `Cache-Control: public, max-age=60,
  stale-while-revalidate=240, stale-if-error=300` (CDN/navegador também
  seguram o último bom em vez de zerar).
- Item filtrado na saída (preço ≤0 ou link não-HTTPS que escape do SQL)
  não some em silêncio: sai do feed com log estruturado
  `[public-feed] ofertas filtradas na saída` (id+motivo) e contagem
  `filteredOut` na resposta. Falha também loga `[public-feed] indisponível`
  com code/retry/se serviu stale.
- `api/public/offers-feed.js` (token): mesmo tratamento 503 + `status`
  live/empty no sucesso; elegibilidade alinhada ao app-feed (preço>0, link
  HTTPS, preço original nulo consistente `IS NOT DISTINCT FROM` — antes
  oferta sem preço original sumia em silêncio neste feed).
- Rate limit público próprio (`lib/security.js`): 429 ganha
  `status:"unavailable"` + `code:"RATE_LIMITED"` (aditivo p/ todos os usos).
- Handler legado Supabase (`supabase/functions/radar-offers-feed/handler.js`):
  mesmo contrato aditivo (status/total null/retryAfterSeconds/filteredOut).
  Divergência conhecida mantida: SQL legado ainda exige preço original não
  nulo; alinhar é decisão separada (muda o que o site atual renderiza).

**O que o frontend (repo `radar-promo-blog` e app) precisa fazer:** tratar
`status` — `empty` = "nenhuma oferta verificada"; `unavailable`/HTTP
429/503 = "feed indisponível, tentando de novo em Xs" respeitando
`retryAfterSeconds`/`Retry-After`, **sem** mostrar 0 ofertas; `stale` =
mostrar as ofertas com "atualizado às `generatedAt`, tentando de novo".
Enquanto o frontend não tratar, a API já não mente: 503/total null não é
mais confundível com catálogo vazio por quem lê o contrato.

## J5 — trava do manual de WhatsApp (decisão do dono pendente)

Emerson ainda não decidiu entre **trava dura permanente** e **lista de
destinos permitidos** para o envio manual de WhatsApp. Preparada trava
segura e reversível por configuração, função intacta e visível:

- Config `radar_whatsapp_manual_locked` (`hatchable.toml`, default
  `"true"`). **Padrão travado**: ausente, `true` ou qualquer valor que não
  seja o destravamento explícito `false` recusa o manual de WhatsApp com
  HTTP 423 `code:"WHATSAPP_MANUAL_LOCKED"`, nada enfileirado.
- Destravado (`false` salvo no Configure/Setup), o manual ainda exige:
  confirmação explícita (`confirmWhatsappManual:true` na requisição; o
  painel pede `confirmAction` nomeando o destino e cancelar não chama a
  API), conexão de grupo verificada ≤24h (GROUP) ou canal habilitado +
  API configurada (CHANNEL), freio de fila e idempotência existentes, e
  **registro** em `activity_log` (`WHATSAPP_MANUAL_ENQUEUE`, oferta/destino/
  modo, sem conteúdo da mensagem) na mesma transação do enfileiramento —
  só grava se a publicação realmente entrou.
- Recorrência (mensagem manual agendada) segue a mesma trava: ativar
  recorrência de WhatsApp travada é recusado (423) e, se a trava fechar
  depois, a ocorrência é pulada sem enfileirar, registrada em
  `schedules.last_error` + log, com o relógio avançando.
- Não afetados: Telegram manual/lote, autopilot automático (segue falhando
  fechado sem destino entregável), configuração/ativação de destinos.

**Decisão exata pendente de Emerson:** (a) manter trava dura — deixar
`radar_whatsapp_manual_locked=true` (ou remover a config do alcance) e o
manual de WhatsApp continua recusado; (b) destravar geral — salvar `false`,
manual liberado para qualquer destino WhatsApp entregável com
confirmação+registro; ou (c) destinos permitidos — exige implementação
nova (allowlist de destinos na config) antes de destravar. Até decidir,
o padrão entregue é (a) reversível.

## Arquivos e testes

Alterados: `lib/public-offers-feed.js`, `api/public/offers-feed.js`,
`lib/security.js`, `supabase/functions/radar-offers-feed/handler.js`,
`lib/whatsapp-destination-core.js`, `api/data.js`, `lib/recurrences.js`,
`public/radar.js`, `hatchable.toml`,
`tests/bloqueadores-j4-j5.test.mjs` (novo, 13 testes: 429 simulado,
stale/expiração, filtrado logado, trava padrão/destravamento/confirmação/
conexão, Telegram intacto, fiação), `tests/public-app-feed.test.mjs`
(header de cache + fixture com link HTTPS), este doc + espelho, índices e
controle de mudanças. Rollback: reverter o diff nos dois ambientes
(GitHub ↔ Hatchable) conferindo hashes; a config nova pode simplesmente
ficar no default travado.
