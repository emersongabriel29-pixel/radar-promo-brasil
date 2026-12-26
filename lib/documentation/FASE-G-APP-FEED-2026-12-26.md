# Fase G — Rota pública app-feed (2026-12-26)

Autorização de Emerson (2026-12-26): executar EC2 + subdomínio grátis + APK
pelo site, incluindo processar o repositório clonado localmente e sincronizar
GitHub ↔ Hatchable mesmo após o aviso de risco de execução. Coleta e
publicação seguem **desligadas**; religamento é etapa separada. Orçamento
R$ 0. Modelo automático, sem avaliação humana. Nenhuma oferta publicada,
nenhuma mensagem enviada.

## Causa do 404

`GET /api/public/app-feed` retornava 404 `Function not found` no Hatchable
v693 porque a rota nunca entrou na main nem no deploy: ela existia só no
commit local `68a8caf` da Fase G, sobre base antiga (`9683f54`), junto com a
fonte Flutter e o CI do APK. A main atual (`90625c3`, sobre `1833847` RLS e
`00b9958` modelo automático) e o Hatchable v693 (403 arquivos, 141 funções)
não tinham `api/public/app-feed.js` nem `lib/public-offers-feed.js`.

## Correção (somente esta frente)

- `api/public/app-feed.js`: rota pública `GET`, somente leitura, com o
  rate-limit público da Fase F (120/min por cliente, mesmo padrão da
  vitrine). Sem segredo no cliente (site/APK).
- `lib/public-offers-feed.js`: portado do commit local da Fase G e adaptado
  ao modelo automático na mensagem de catálogo vazio. Elegibilidade igual à
  da vitrine: conta ativa do slug público, oferta `APPROVED`/`PUBLISHED` e
  preço oficial `OFFICIAL_API` verificado há ≤24h batendo com o preço
  armazenado. Paginação/busca/categoria/lojas/ordenação parametrizados,
  `catalog=1`, preços em centavos (`priceUnit=BRL_CENTS`,
  `contractVersion=5`), `status: live|empty`. Catálogo vazio é honesto:
  `total: 0`, `offers: []`, nenhuma oferta inventada.
- `tests/public-app-feed.test.mjs`: contrato do feed (parse/clamp,
  elegibilidade parametrizada, vazio honesto, catálogo, página live).
- Este documento em `docs/` + espelho `lib/documentation/`, entrada no
  `INDICE.md` (dois lados) e registro em `CONTROLE-DE-MUDANCAS.md` (dois
  lados).

Fora desta frente: fonte Flutter/APK, site/blog, EC2/subdomínio, religar
coleta/publicação, publicar oferta ou enviar mensagem. O feed com token
`/api/public/offers-feed` segue inalterado.

## Verificação e rollback

Testes locais, commit na main do GitHub, deploy no Hatchable, hashes
idênticos dos arquivos de produção nos dois lados e chamada real à rota em
produção respondendo catálogo vazio honesto — evidências no relatório da
tarefa e no `CONTROLE-DE-MUDANCAS.md`. Rollback: remover
`api/public/app-feed.js` (rota aditiva, sem migração nem dado alterado) nos
dois lados e redeployar.
