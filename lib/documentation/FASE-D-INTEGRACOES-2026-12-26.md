# Fase D — Integrações (2026-12-26)

Diagnóstico com testes de leitura ao vivo (sem publicar, sem enviar, sem gasto):
Shopee `productOfferV2` retornou VALIDATED (1 item) em 2026-12-26 com a mesma
credencial que deu System Error 10000 em 2026-12-25 — erro transitório do
provedor; rota de integração ganhou a mesma repetição única limitada
(10000/10030) que o job já tinha (`lib/shopee-api-errors.js`).
Mercado Livre: catálogo sem preço/`buy_box_winner`, `/products/{id}/items` e
`/sites/MLB/search` com 403 `PA_UNAUTHORIZED_RESULT_FROM_POLICIES`; preço
oficial de anúncio só via `/items/{MLB...}` de link/ID fornecido e link de
afiliado pelo portal oficial — resposta de `/api/mercadolivre/products` agora
declara `priceStatus`/`pricePath` em vez de preço nulo silencioso.
Atribuição: Telegram, WhatsApp-canal e bridge n8n substituíam o link
rastreável `/api/r/<publicação>` pelo afiliado direto (0 atribuição por
grupo/oferta; `marketplace_subids` vazio nos 20 grupos). Novo
`lib/tracking-link.js` (tracking + SubID determinístico alfanumérico) ligado
nos três canais; `/api/r/` mantém link de publicação PUBLISHED mesmo se a
oferta for arquivada pela regra das 48h. Coleta/publicação seguem desligadas.
Rollback: reverter o commit da Fase D nos dois lados (GitHub+Hatchable).
