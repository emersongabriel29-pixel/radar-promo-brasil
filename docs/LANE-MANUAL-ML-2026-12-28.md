# Lane manual Mercado Livre — 28/12/2026

Autorização: Emerson, 2026-12-28, “Faça” e confirmação para processar o clone local apesar do aviso de risco.

## Problema
A API oficial do Mercado Livre descobre mais vendidos, mas o preço do anúncio segue bloqueado (403) e não gera link de afiliado. A página oficial de afiliados resolve elegibilidade, preço do momento e link `meli.la` gerado no Gerador oficial, sem feed/API programática oficial.

## Comportamento novo
- Painel, aba Criação rápida: cartão “Lane manual Mercado Livre (meli.la)”, lote de até 50 linhas `link meli.la | título | preço atual | preço anterior | imagem | URL do produto`.
- Confirmação obrigatória: link gerado no Gerador oficial e preço conferido manualmente agora.
- Rota `POST /api/mercadolivre/manual-lane` (member): valida host exato `meli.la`, dedup no lote e por `affiliate_url`, cria/atualiza oferta `PENDING`, `source=MERCADO_LIVRE`, `imported_by=ML_MANUAL_AFFILIATE_PAGE`.
- Preço gravado em `offer_price_history` como `MANUAL_AFFILIATE_PAGE`, com `verified_at=now()`. Não é `OFFICIAL_API` e nunca é rotulado como tal.
- Importar não coleta, não enfileira e não publica. Depois, a oferta só anda pelos caminhos existentes: ranking/automático, manual avulso, lote e feed, todos atrás da porta única (contenção WhatsApp, tetos 2/turno e 2/destino/dia no piloto, freio 56/672, mídia cai pra texto, idempotência/registro).
- Validade: preço oficial `OFFICIAL_API` fresco por 24h; preço manual `MANUAL_AFFILIATE_PAGE` fresco por 48h. A última linha confiável precisa bater com preço atual/original; divergência mais recente bloqueia. Sem revalidação em 48h, expiração/leitura/DISPATCHING block valem igual.
- Sem scraping, sem cookie/sessão, sem endpoint interno, sem extensão de terceiro e sem tag inventada por edição de URL.

## Arquivos
`lib/trusted-price.js`, `lib/mercadolivre-manual-lane.js`, `api/mercadolivre/manual-lane.js`, `lib/offer-expiry-core.js`, `lib/offer-expiry.js`, `lib/autopilot.js`, `lib/delivery.js`, `api/data.js`, `api/batches.js`, `lib/public-offers-feed.js`, `api/public/offers-feed.js`, `api/public/storefront.js`, `public/radar.js`, `tests/mercadolivre-manual-lane.test.mjs`, este documento e espelhos em `lib/documentation/`.

## Riscos e limites
Preço manual pode mudar na loja antes de 48h; a validade curta e a expiração são a proteção. Reimportar o mesmo `meli.la` atualiza preço e renova o carimbo. Social/vídeo/readiness continuam contando só `OFFICIAL_API` nesta fatia. Coleta/publicação não foram religadas por esta mudança.

## Rollback
Reverter o commit nos dois ambientes conferindo hashes; ofertas já importadas permanecem e expiram em 48h sem revalidação.
