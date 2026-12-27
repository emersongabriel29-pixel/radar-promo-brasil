# Pacote Stitch/Emerson — WhatsApp automático + avulso, contenção piloto (27/12/2026)

Base: clone local `723126d`. Somente edição local + testes: sem commit,
push, deploy, religamento de coleta/publicação, envio real ou IA paga.
Nenhuma função removida. Fonte de verdade desta tarefa: este clone;
GitHub/Hatchable não foram alterados nem declarados sincronizados.

## Modelo

WhatsApp é canal **automático como Telegram, Site e App**, com **envio
avulso (manual) em todos os canais**. A contenção atual é **porta de
etapa do piloto, sem destino válido** — não cadeado permanente. A trava
dura anterior (`radar_whatsapp_manual_locked`, decisão das 18h) foi
substituída por esta contenção; a config legada ficou inerte/documentada.

## Segurança: lista explícita + abertura separada

- `radar_whatsapp_pilot_destination_ids` (nova, **vazia por padrão**):
  IDs **internos** de `promo_groups`, separados por vírgula/espaço.
  ID externo (`@g.us`, `@newsletter`, telefone) não é aceito na lista.
- `radar_whatsapp_pilot_open` (nova, **`false` por padrão**): flag de
  abertura separada, decisão de Emerson.
- Fora da lista ou com a etapa fechada, **automático e avulso, por
  qualquer entrada, não enfileiram nem entregam** — inclusive destino
  novo válido e fila preexistente (não claimável na ponte de grupo nem
  no entregador de canal). Recusas do avulso/PUT/recorrência são
  registradas em `activity_log` (`WHATSAPP_PILOT_REFUSED`, sem ID
  externo/telefone/segredo); enfileiramento avulso registra
  `WHATSAPP_MANUAL_ENQUEUE`/`WHATSAPP_MANUAL_REQUEUE` na transação.

### Critérios de abertura (todos, juntos)

1. Destino na lista explícita do piloto (ID interno).
2. Flag de abertura ligada por decisão de Emerson.
3. Destino válido: tipo com entregador, ativo, ID oficial, permissão/
   conexão verificada — GROUP com conexão ACTIVE, suporte a grupo,
   grupo verificado e diagnóstico ≤24h; CHANNEL com
   `radar_whatsapp_channel_enabled=true` + API configurada + cron do
   canal religado por ordem explícita.
4. Tetos/freio: piloto (turno, destino/dia — canal incluído),
   profundidade de fila 56/destino e 672 total.
5. DISPATCHING block (rechecagem antes de entregar, todos os canais).
6. Avulso: confirmação explícita + idempotência (chave do cliente
   opcional ou determinística oferta+destino+agendamento; duplicidade
   ativa recusada sem duplicar).

## Inventário de destinos WhatsApp (validade × piloto)

| Tipo | Entregador | Válido quando | Piloto |
|---|---|---|---|
| `GROUP` | Ponte n8n (`claimNextWhatsapp`) | Ativo, ID oficial, conexão verificada ≤24h com o grupo na lista verificada e suporte a grupo | Incluível na lista; fora dela não enfileira/claim |
| `CHANNEL` | `api/jobs/whatsapp-channel.js` (cron comentado) | Ativo, link/JID de canal, flag do canal + API (`whatsapp_channel_api_url` + chave) configurados | Incluível; hoje **fechado** (flag/API/cron) |
| `COMMUNITY` | Nenhum verificado | Cadastro/preparo apenas | **Excluída** mesmo se listada |
| Outro/desconhecido (individual, broadcast, status…) | Nenhum | Não é destino de publicação do Radar | **Excluído** |
| Telegram / Site / App / social | Próprios | Regras próprias | Fora da allowlist WhatsApp; avulso e automático intactos |

Cadastro, pausa/ativação e preparo de destino/conexão continuam
operáveis fora da lista; a contenção atua em enfileirar/claim/entregar.

## Gaps auditados corrigidos

- **Bypass PUT publication**: `PUT entity=publication status=READY/
  SCHEDULED` em WhatsApp agora exige contenção + confirmação + destino
  válido e registra recusa/requeue (antes ressuscitava sem gate).
- **Registro de recusa** em `activity_log` (avulso, PUT, recorrência
  ativar/executar, destino não pronto, fila cheia, duplicidade).
- **Tela**: banner/hero/conexões/confirm do avulso descrevem modelo
  automático+avulso e contenção piloto (sem "travado permanente").
- **Share nativo**: destino WhatsApp não abre share/clipboard com
  instrução de anexar ao WhatsApp fora da contenção; demais destinos
  mantêm share genérico sem instrução WhatsApp e sem prometer entrega.
- **Fila preexistente fora da allowlist não claimável**: seleção e
  claim da ponte de grupo e do canal filtram lista+abertura; hourly não
  promove `SCHEDULED/WAITING_CONNECTION → READY` fora da contenção.
- **DISPATCHING grupo recheca** na ponte (antes só Telegram/canal),
  com backfill na janela do pull.
- **Fronteira 24h consistente e inclusiva**: exatamente 24h00 ainda é
  fresco (JS `<=24h`; SQL `verified_at >= now()-24h AND <= now()`) em
  claim, produtor, avulso/lote, feed Site/App, storefront, social e
  conexão de grupo; verificação futura não conta.
- **Nunca revalidada** tem motivo próprio
  (`NEVER_REVALIDATED_OFFICIAL_PRICE`; vencida:
  `NEVER_REVALIDATED_EXPIRED_48H`).
- **RETRY terminal sem zumbi**: sem caminho, `CANCELLED` com motivo —
  expirada 48h, `ARCHIVED`/`REJECTED` (e terminais correlatos),
  PROMOTION sem oferta/oferta inexistente, preço oficial divergente
  sem caminho. Com caminho (oficial >24h e <48h batendo, nunca
  revalidada dentro das 48h, oferta ainda não aprovada), `RETRY`.
  Mensagem sem oferta (recorrência) não é bloqueada por preço.
- **Disparo barrado não consome turno piloto**: backfill em ondas no
  Telegram, janela 8× no canal e 4× no pull da ponte; contadores
  antes/depois (`countersBefore/countersAfter`, deferred/cancelled)
  no resultado e em `last_result` do Telegram.
- **Canal hoje fechado / autopilot fechado**: documentado; flag do
  canal `false`, cron comentado, coleta/publicação desligadas.
- **Case da config da URL**: leitores usavam `WHATSAPP_CHANNEL_API_URL`
  e nunca viam o valor; canônico é `whatsapp_channel_api_url`
  (hatchable.toml), centralizado em constante.

## Arquivos

Núcleo/loader: `lib/whatsapp-destination-core.js`,
`lib/whatsapp-containment.js` (novo), `lib/offer-expiry-core.js`,
`lib/offer-expiry.js` (estado+settle da rechecagem), `lib/delivery.js`
(claim com contenção), `lib/whatsapp-channel.js` (case da URL).
Entradas: `lib/autopilot.js`, `api/data.js`, `lib/recurrences.js`,
`lib/whatsapp-rotation.js`, `api/n8n/bridge.js`,
`api/jobs/whatsapp-channel.js`, `api/jobs/telegram.js`,
`api/jobs/hourly.js`, fronteira 24h em `api/batches.js`,
`lib/social-autopilot.js`, `lib/public-offers-feed.js`,
`api/public/offers-feed.js`, `api/public/storefront.js`,
`api/readiness.js`. Tela: `public/radar.js`. Config:
`hatchable.toml`, `.env.example`. Testes:
`tests/pacote-stitch-whatsapp-2026-12-27.test.mjs` (novo) +
ajustes em bloqueadores J4/J5, J2/J6/J10, frente A, delivery gate,
social gate e queue contract.

## Gaps/limites restantes (honestos)

- Lote (`api/batches.js`) continua Telegram-only por desenho; avulso
  WhatsApp é por oferta (publicação manual/recorrência). Lote WhatsApp
  seria função nova, não incluída neste pacote.
- Recuperação de `RETRY/FAILED` por revalidação em coletores
  (Shopee/AliExpress) pode voltar item WhatsApp a `RETRY`, mas o claim
  segue barrado fora da lista/abertura.
- Resultado da ponte (`result`) de item já `DISPATCHING` continua
  registrável mesmo fora da lista: é confirmação de entrega já
  despachada, não novo envio.
- Abrir a etapa, religar coleta/publicação/cron do canal e escolher
  destinos da lista são decisões futuras de Emerson; nada foi religado.

## Rollback

Reverter o diff local nos dois ambientes conferindo hashes. Configs
novas têm padrões seguros (lista vazia, abertura fechada) e podem
permanecer; nenhuma migração foi criada.
