# Regra das 48 horas — expiração automática de ofertas sem preço oficial (2026-12-25)

Ordem literal de Emerson em 2026-12-25 às 21:41: "48 horas as ofertas devem ser excluídas automaticamente apos esse prazo."

## Regra

- Oferta ativa (`PENDING`, `READY`, `APPROVED`, `PUBLISHED`, `SCHEDULED`) com mais de **48 horas sem revalidação de preço oficial** (`offer_price_history.source_type='OFFICIAL_API'`) é excluída automaticamente do catálogo/fila ativa.
- Referência temporal: `max(verified_at)` das linhas `OFFICIAL_API` da oferta; oferta nunca revalidada usa `offers.created_at` (criação/importação).
- O snapshot diário (`DAILY_SNAPSHOT`, `verified_at` NULL) **não** conta como revalidação oficial e nunca renova o prazo.
- Exclusão = expiração registrada e reversível: `status='ARCHIVED'` + marcador `EXPIRADA_48H_SEM_PRECO_OFICIAL@<timestamp UTC> prev_status=<anterior> ref=<referência>` anexado a `classification_reason` (texto original preservado). **Sem DELETE físico**; histórico de preços e publicações permanecem.
- Publicações ainda na fila (`READY`/`RETRY`/`SCHEDULED`) de ofertas expiradas são canceladas (`CANCELLED` + marcador em `error_message`).
- Reativação (atualizado 26/12/2026, modelo automático): oferta expirada volta automaticamente pelo ranking se houver nova revalidação oficial ≤24h batendo com o preço, ou por override humano no PUT de `api/data.js` com revalidação ≤48h (HTTP 412 sem preço oficial fresco). Publicação continua exigindo preço oficial ≤24h + oferta aprovada (automática por ranking ou override). Ver MODELO-AUTOMATICO-SELECAO-2026-12-26.md.

## Implementação

- `lib/offer-expiry-core.js` — núcleo puro (constantes, referência temporal, `isOfferExpired48h`), testável sem Hatchable.
- `lib/offer-expiry.js` — `expireStaleOffers({limit})`: lote limitado (padrão 1.000, teto 5.000), idempotente, retorna `{expired, byPrevStatus, publicationsCancelled, remainingStale, batchLimit}` e registra log `[offer-expiry-48h]`.
- `api/jobs/offer-expiry-48h.js` — rota `access='scheduler'`, só expiração: não coleta, não publica, não envia mensagem, sem gasto.
- `hatchable.toml` — `[[cron]] path="/api/jobs/offer-expiry-48h" schedule="23 * * * *"` (de hora em hora, mínimo do plano Free; o cron do snapshot diário `17 9 * * *` permanece). Os crons de coleta/publicação pausados desde 2026-12-03 **não** foram religados.
- `api/data.js` — gate de reativação; `lib/offer-flow-policy.js` — expirada fora do fluxo.
- `tests/offer-expiry-48h.test.mjs` — contrato da regra.

## Aplicação às ofertas existentes (2026-12-25)

Antes: `APPROVED` 2.502 + `PENDING` 2 ativas, nenhuma com preço oficial ≤48h (último `OFFICIAL_API` das ativas em 2026-12-02). Todas expiram pela regra, zerando o catálogo aprovado e a base do snapshot diário até haver novas ofertas revalidadas e aprovadas — impacto aceito pela ordem de Emerson. Contagens finais, commit, versão Hatchable e hashes: registrados no relatório da tarefa e no commit desta alteração.

## Rollback

Reversível por oferta: voltar `status` ao `prev_status` do marcador (só faz sentido após nova revalidação oficial). Desligar o job: comentar o `[[cron]]` em `hatchable.toml` nos dois ambientes (GitHub + Hatchable) e redeployar.
