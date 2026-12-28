# Painel: faixa de saúde, selo seco/real, impacto e busca global — 27/12/2026

Autorização de Emerson (23:28–23:29): ideias úteis podem incluir, inclusive
nas outras funcionalidades do painel; olhar o todo antes, confirmar efeitos.
Base GitHub `e56b028`/Hatchable v727, hashes idênticos antes da edição.

- **Faixa de saúde em todas as 25 abas** (`healthStrip`): coleta/publicação
  desligadas por decisão, fila IDLE/prontas, freio 56/672, piloto
  2/destino/dia, ofertas aprovadas, destinos ativos, prontidão, áreas sem
  atualizar e hora America/Sao_Paulo. Só informa; não trava função.
- **Selo seco/real**: SECO · nada envia enquanto coleta/publicação estão
  desligadas; REAL · envia só se o estado registrar religamento.
- **Confirmação de impacto**: toda `confirmAction` mostra efeito no todo
  (ranking, fila/freio, destinos, site/app, expiração 48h) antes de valer.
- **Busca global** no topo: aba/função, oferta, destino e modelo pelo nome;
  só navega, não executa ação nem envia nada.
- Nenhuma função removida (25 abas), coleta/publicação seguem desligadas,
  nada religado/enviado, sem IA paga. Arquivos: `public/radar.js`,
  `public/radar-panel-v6.css`, `pages/index.js` (cache v8),
  `tests/painel-saude-busca-2026-12-27.test.mjs`, este doc + espelho.
- Rollback: reverter o commit nos dois ambientes conferindo hashes.
