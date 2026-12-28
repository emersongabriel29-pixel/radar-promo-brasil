# Porta única de política + mídia inválida + fronteira do dia + corrida + cota 429

> **Faixa de superado (28/12/2026):** Porta única vigente; a decisão 'mídia inválida barra' foi revogada em 27/12 22:04 — mídia inválida cai pra texto (MIDIA-FALLBACK-TEXTO-2026-12-27.md).

Data: 2026-12-27. Autorização: Emerson, "100% full trio" (18:49).
Estado: código + testes no clone, **sem commit/push/deploy, coleta e
publicação continuam desligadas, nenhum envio real**. Nenhuma função foi
removida; ranking (`lib/publication-priority.js`) não foi tocado.

## O que mudou

### 1. Porta única (`lib/policy-gate.js`)
Decisão pura + contagens do livro único (`publications`) + guarda atômica
de claim + registro de aceite/recusa em `activity_log`
(`POLICY_GATE_ALLOWED`/`POLICY_GATE_REFUSED`, sem ID externo/segredo).
Ordem da decisão: dry-run → contenção piloto WhatsApp (lista explícita
vazia barra qualquer destino, automático ou avulso) → mídia inválida →
idempotência → teto 2/turno → teto 2/destino/dia → freio 56/672.
DISPATCHING block (preço >24h/48h) segue em `lib/offer-expiry.js`
(`settleDispatchRecheck`), invocado por todos os entregadores após o claim.

Caminhos ligados (grep `INSERT INTO publications/social_posts` + envios):
automático (`lib/autopilot.js`), manual avulso e PUT e Criação rápida
(`api/data.js`), lote (`api/batches.js`), recorrência
(`lib/recurrences.js`), scheduler Telegram (`api/jobs/telegram.js`) e
`scheduler.now` manual (`lib/scheduler-now.js`), pull ponte WhatsApp
GROUP (`api/n8n/bridge.js` — lacuna dos tetos 2/2 fechada), canal
WhatsApp (`api/jobs/whatsapp-channel.js`), Clone
(`api/clone/whatsapp-incoming.js`, importa PENDING, nunca publica direto),
autopilot social + aprovar/retry (`lib/social-autopilot.js`,
`api/social/autopilot.js`) e Agente Social
(`api/agents/social-media.js`, só rascunho).

Tetos contando **todos os caminhos juntos**: o livro é `publications`;
DISPATCHING de qualquer caminho ocupa vaga do turno e PUBLISHED de hoje
+ DISPATCHING ocupam o teto do destino/dia. Enfileirar não consome vaga
do turno (quem consome é o claim), mas manual/lote/recorrência respeitam
o teto do dia já no enqueue. Social: manual não fura mais o teto diário
(`MAX_SAFE_INTEGER` removido) e o dispatch respeita 2/turno e
2/canal/dia do piloto com guarda no claim.

### 2. Mídia inválida (`lib/media-policy.js`)
Validada antes de enfileirar (automático, manual, lote, social, Criação
rápida) e antes de consumir vaga do turno nos entregadores.
**Decisão segura: fallback texto = barrar a oferta.** Os "text fallback"
de Telegram e canal WhatsApp foram removidos. Permanente (URL inválida,
404/410, tipo/tamanho, arquivo recusado pelo provedor) → `FAILED`
terminal registrado; transitório (download/storage, 429/5xx) → `RETRY`
com espera 15min/1h e teto de 3 tentativas, depois `FAILED` terminal.
Acabou o `RETRY +6h` sem teto. A oferta é preservada (PENDING/registro),
só a publicação não nasce/sai sem mídia válida; mensagem manual
(`MESSAGE`/recorrência) não tem mídia e não é afetada.

> Conflito registrado: a Regra Master (§17.5) previa fallback texto e
> imagem opcional. Esta frente aplicou a decisão da tarefa ("barrar"),
> preservando a oferta. Confirmar com Emerson na integração se a Regra
> Master deve ser atualizada ou se o fallback volta.

### 3. Fronteira do dia + corrida
Dia sempre America/Sao_Paulo (`saoPauloDayKey/DayStart`,
`policyDayStartSql`), inclusive chave de idempotência do automático
(antes: timezone da conta). Corrida: claims já serializam na trava da
conta (`SELECT ... FROM accounts FOR UPDATE`); `policyClaimGuardSql`
embute os tetos **dentro** do UPDATE de claim (Telegram, ponte GROUP via
`lib/delivery.js`/`lib/whatsapp-rotation.js`, canal, social), relidos sob
a trava. Vagas do turno são dimensionadas com o DISPATCHING de todos os
caminhos antes de cada onda/pull. Teste de concorrência simulada com
PGlite em `tests/policy-gate-2026-12-27.test.mjs`.

Limite honesto: o teto "2/turno" conjunto é garantido como no máximo 2
DISPATCHING simultâneos por conta + no máximo 2 por invocação de turno;
não existe um relógio global de "turno" entre invocações sequenciais
(isso é o teto destino/dia + espaçamento do piloto).

### 4. Cota 429 (`lib/collection-quota.js` + `lib/http-retry.js`)
Orçamento por provedor (60 chamadas/min, compartilhado entre jobs do
mesmo provedor): sem orçamento a chamada nem sai
(`COLLECTION_BUDGET_EXHAUSTED` + `retryAfterSeconds`). `Retry-After`
(segundos ou HTTP-date) respeitado de verdade: espera longa não vira
retry após 10s — o 429 volta intacto e o ciclo recua. Cache de leitura
só GET 200 com TTL curto. Ligado em Shopee/AliExpress/Lomadee (cache só
no GET da Lomadee) e nos resolvedores da extensão. **Coleta não foi
religada**; isto só limita o ritmo quando ela rodar por ordem dele.

## Testes
- Novos: `tests/policy-gate-2026-12-27.test.mjs` (15 testes: porta,
  tetos conjuntos, fronteira SP, mídia, cota/cache/Retry-After, guarda
  SQL, corrida simulada PGlite, contrato de ligação dos caminhos).
- Relacionados verdes: pacote Stitch WhatsApp, bloqueadores J2–J10/J4–J5,
  bloqueios Frente A, delivery master, classification, fila/freio,
  scheduler/clone, social, recorrências.
- `npm run build` verde (253 arquivos).

## Lacunas honestas
- Contagens do canal WhatsApp usam a conta do primeiro candidato para
  dimensionar o turno; a guarda atômica por claim continua por conta.
- Orçamento/cache de coleta são em memória do processo (reinício zera a
  janela); não há contador persistente novo (limite de tabelas do plano).
- Registro de aceite é por decisão relevante (recusas sempre; aceites em
  Clone/Agente Social/scheduler.now), não por item do automático, para
  não inundar o `activity_log`.
- `docs/INDICE.md`/`docs/CONTROLE-DE-MUDANCAS.md` não foram editados
  nesta frente (arquivos em uso por outra frente do trio); integrar este
  documento ao índice na consolidação.
