# Bloqueios antes de religar — Frente A (piloto Telegram, WhatsApp, Shopee)

Data: 2026-12-26. Autorização de Emerson: "Corrige os bloqueios antes de
religar". Base: clone local `cad7767` (= produção GitHub `cfc8864` /
Hatchable v695). Esta frente é **código local + testes + commit local**:
sem push, sem deploy Hatchable, sem religar coleta/publicação, sem envio
real, orçamento R$ 0. Modelo automático, preço oficial ≤24h e expiração
de 48h intactos. Sincronização GitHub ↔ Hatchable aguarda aprovação.

## 1. Auto-armamento do Telegram → modo piloto seguro por padrão

Antes: ao enfileirar, o autopilot armava o entregador em
`max(now+1s, next_turn_at)`; com `next_turn_at` vencido desde 2026-12-03,
religar disparava ~14 mensagens reais em ~1 segundo, sem forma de testar a
fila sem publicar.

Agora (`lib/pilot-core.js` puro + `lib/pilot.js` carregador de config):

- `radar_pilot_mode` padrão **`pilot`**: turno entrega no máximo
  `radar_pilot_max_per_turn` (padrão 2), cada destino no máximo
  `radar_pilot_max_per_destination_day` (padrão 2/dia America/Sao_Paulo,
  aplicado no SQL da janela e dentro do turno), armamento nunca antes de
  `radar_pilot_min_arm_delay_minutes` (padrão 15 min) após enfileirar,
  mesmo com `next_turn_at` vencido, e espaçamento entre mensagens de
  `radar_pilot_message_spacing_seconds` (padrão 10s).
- **`dry-run`** é prévia real: autopilot não enfileira/aprova/arma;
  `api/jobs/telegram.js` e `api/jobs/whatsapp-channel.js` respondem a
  prévia (`sideEffects:false`) sem claim nem envio. Também aceito por
  `dryRun:true` no corpo, em qualquer modo.
- **`live`** só com opt-in explícito (`radar_pilot_mode=live`): restaura
  `batch_size` e armamento anterior. O freio de profundidade (56/destino,
  672 total) continua valendo em todos os modos.
- Teste de entrega ponta a ponta preparado e nomeado:
  `tests/telegram-entrega-ponta-a-ponta.test.mjs` — pulado por padrão, só
  roda com `RADAR_TELEGRAM_E2E=1` + token + chat de teste, com ordem
  explícita de Emerson. Nenhum envio real foi executado nesta frente.

## 4. WhatsApp GROUP × CHANNEL alinhados

Antes: produtor só enfileirava `GROUP`, entregador de canal só atende
`CHANNEL`, sem cron declarado — publicação nasceria morta ocupando o freio.

Agora (`lib/whatsapp-destination-core.js`, regra única pura): destino
WhatsApp só entra na fila se for entregável agora — `GROUP` com conexão
ACTIVE, suporte a grupo confirmado, grupo verificado e diagnóstico ≤24h
(mesmo predicado do claim da ponte n8n); `CHANNEL` com
`radar_whatsapp_channel_enabled=true` (padrão `false`) **e** API do canal
configurada (só presença/formato são checados, nunca o valor da chave);
`COMMUNITY` segue sem entregador. Sem destino entregável, nenhum candidato
WhatsApp é gerado (`whatsappSkippedNoDestination` no resumo do autopilot)
e o freio não é ocupado. Mesma regra na publicação manual e na ativação
de recorrência (`api/data.js`, `lib/recurrences.js`). O cron do canal
existe só como template comentado em `hatchable.toml`; religar exige ordem
explícita junto com o flag.

## 5. Shopee: teto por rodada + anti-repetição multi-dia

Antes: importação sem teto configurável e fingerprint com o dia — o mesmo
produto voltava como oferta nova e repostava no dia seguinte.

Agora: `radar_shopee_max_per_round` (padrão 10, igual ao lote anterior)
limita o processamento/importação por rodada no job e na importação manual;
excedente fica `DISCOVERED` para a próxima rodada (quota controla ritmo,
não elegibilidade — nada é descartado). Fingerprint Shopee estável entre
dias (`stableAcrossDays` em `lib/automation.js`; demais fontes mantêm o
dia): produto conhecido **revalida o preço oficial na oferta existente**
(preço atualizado + histórico `OFFICIAL_API` novo, gate ≤24h intacto), sem
oferta/publicação nova, sem tocar `REJECTED`/`DUPLICATE_MERGED` e sem
mudar status (`ARCHIVED` revalidada volta só pelo ranking do autopilot).

## Arquivos

Novos: `lib/pilot-core.js`, `lib/pilot.js`,
`lib/whatsapp-destination-core.js`, `lib/shopee-import-core.js`,
`tests/bloqueios-frente-a.test.mjs`,
`tests/telegram-entrega-ponta-a-ponta.test.mjs`, este documento (+ espelho
`lib/documentation/`). Alterados: `lib/autopilot.js`, `lib/automation.js`,
`lib/recurrences.js`, `api/jobs/telegram.js`, `api/jobs/whatsapp-channel.js`,
`api/jobs/shopee.js`, `api/integrations/shopee.js`, `api/data.js`,
`hatchable.toml`, `.env.example`, `tests/automation.test.mjs` (contrato da
seleção WhatsApp), `docs/INDICE.md`, `docs/CONTROLE-DE-MUDANCAS.md` (+
espelhos). Sem migração, sem tabela nova, sem cron novo ativo (só snapshot
de preços e expiração 48h, como antes).

## Limites honestos

- O piloto limita ritmo, não prova entrega: a primeira rodada real segue
  sendo publicação real observada, com o teste ponta a ponta preparado.
- Itens WhatsApp já enfileirados antes desta correção (hoje: fila zerada)
  só saem por expiração de 48h; o produtor novo não gera mais item morto.
- Fingerprint estável torna a dedupe Shopee permanente por produto/loja:
  repost do mesmo produto só se nunca publicado e revalidado (ranking);
  produto já publicado não reposta em dia nenhum. Ofertas Shopee antigas
  com fingerprint com dia não são fundidas retroativamente — a primeira
  coleta após o deploy pode criar uma oferta estável paralela por produto
  já conhecido; daí em diante, dedupe total.
- Teto diário do piloto conta `PUBLISHED` do dia; `WAITING_CONFIRMATION`
  não conta (entrega incerta não é entrega confirmada).
