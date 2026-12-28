# Coletor Mercado Livre dry-run — tentativa 2026-12-27

Ordem de Emerson: "Tente" tirar ofertas do Mercado Livre, ML dentro do
piloto, mais vendidas primeiro, sem limiar fixo. Coleta/publicação seguem
desligadas; nada publicado/enfileirado.

## Evidência ao vivo antes da mudança (2026-12-27 ~23:00 America/Sao_Paulo)
- `/api/mercadolivre/health`: 200, conectado, identidade confirmada.
- `/api/mercadolivre/products?q=fone bluetooth`: catálogo `/products/search`
  200 com 20 produtos, **preço null em todos**; `/products/{id}/items`
  **403 PA_UNAUTHORIZED_RESULT_FROM_POLICIES** nos 3 enriquecidos.
- Histórico: `/sites/MLB/search` 403 na mesma conexão; preço oficial só
  `/items/{MLB...}` individual; link de afiliado só portal oficial, sem
  endpoint público de geração.

## Mudança
- `lib/mercadolivre-collector.js`: coletor seco oficial — mais vendidos
  `/highlights/MLB/category/{id}` (top 20 BEST_SELLER), ITEM direto
  `/items/{id}` (preço oficial, sold_quantity), PRODUCT via
  `/products/{id}/items` quando permitido. Ranking vendas desc,
  desconhecido neutro 99, posição highlights desempata. Sem gravar,
  sem enfileirar, `safeToAutoPublish=false`, afiliado null/portal.
- `api/mercadolivre/collector-dry-run.js`: GET member, somente leitura,
  evidência por rota (status/código), blocker nomeado se zero oferta.
- `lib/direct-connectors.js`: allowlist meliGet ganha highlights/trends/categories.
- `api/mercadolivre/connect.js`: removido `scope:'offline_access read write'`
  — scope estreito reduz token às permissões pedidas; sem scope o token
  carrega as permissões funcionais do app no DevCenter. **Exige reconectar
  OAuth pelo Emerson** pra token novo valer; token atual segue o antigo.

## Testes
`tests/mercadolivre-collector.test.mjs` 4/4; build 256 arquivos OK.

## Pendente pra oferta ML real no fluxo
1. Reconexão OAuth sem scope (Emerson) e reteste highlights/search/items.
2. Se highlights der ITEM com preço: ligar descoberta seca ao fluxo
   automático em etapa separada, com ordem de religar.
3. Link de afiliado: sem endpoint público; portal oficial ou decisão.
Rollback: reverter commit nos dois ambientes conferindo hashes.
