# Reestruturação completa do painel — 2026-12-27

Pedido de Emerson: "Na verdade faça uma reestruturação completa", com as regras
literais: nenhuma função sai, todas essenciais; automático é a ideia
principal, clique manual avulso bem-vindo; cada função visualmente organizada
na sua aba, nada escondido, nada somente leitura forçado.

## O que mudou
- Navegação: 25 funções, cada uma na sua aba visível na sidebar, agrupadas
  por Operação automática (Central, Monitoramento 24h, Ofertas e cupons,
  Filas e agendamento, Modelos, Escalonador), Canais de mensagem (Telegram
  Canais/Bots, WhatsApp Destinos/Conexões), Site e App, Clique manual avulso
  (Modo clone, Criação rápida, Curador, Estúdio de IA, Tráfego, Agente Radar
  Social, Assistente, Leads, Conta/vitrine), Análise (Relatórios) e Gestão
  (Integrações, Segurança e LGPD, Consumo de IA). Fim do arquivo oculto e do
  rótulo "(arquivado)"; hashes antigos seguem válidos por alias.
- Faixa de estado real (`stateStrip`) em Central/Filas/Ofertas/Relatórios:
  automático é o padrão, coleta/publicação desligadas por decisão, fila IDLE,
  freio 56/destino e 672 total, ofertas aprovadas e destinos ativos.
- Vazios honestos (`emptyState`/texto novo de `empty`): vazio é o esperado
  com a coleta desligada. Selos verdadeiros (`pillFor`): fila/cupom pelo
  status real, escalonador sem verde fixo, conformidade sem tentativas nunca
  mostra 100%.
- Chrome morto fora: rail de Ofertas, sub-abas genéricas, "Conexões" global
  da topbar. Ofertas ganha busca no catálogo e exemplos rotulados como
  exemplos, não ofertas.
- Bugs corrigidos: modal de destino nasce na plataforma da tela (Telegram
  não abre mais WhatsApp); preferências do criador carregam em Ofertas
  (`afterRender` único, também resolve Consumo de IA pela aba); vitrine abre
  com o estado real de publicação; alias `#content` removido (skip-link);
  ações do WhatsApp voltam para WhatsApp · Conexões, não para Conta.
- Confirmação nas ações reais: teste Telegram (envia mensagem), remover
  número WhatsApp, pausar bot, ativar/gerar/executar Agente Social e gerar
  IA (Estúdio, Curador, Assistente, oferta).
- Fundação visual: `public/radar-panel-v6.css` com tokens únicos (azul
  preservado), sidebar com rolagem própria, item ativo com borda lateral,
  pills/cards/tabelas consistentes, mobile com alvos de 44px. Apoio de
  design do Gemini (camada gratuita, sem dados sensíveis no prompt),
  decisões adaptadas à identidade existente.

## Preservado
Backend, ranking automático, freio 56/672, regra 48h, backup, telas
Site/App como padrão honesto. Coleta/publicação seguem desligadas; nada foi
religado, publicado ou enviado.

## Arquivos
`public/radar.js`, `public/radar-panel-v6.css` (novo), `pages/index.js`,
`tests/menu-destinos-site-app.test.mjs` (atualizado ao novo modelo).

## Testes
Build de fonte e teste do menu executados na tarefa; suíte completa e
sincronização GitHub↔Hatchable registradas no relatório da tarefa.
Rollback: reverter o commit e redeployar a versão anterior no Hatchable.

## Continuação — sessão das 4 abas + responsivo (2026-12-27)
Autorização literal de Emerson: "Pode processar o clone local do Radar e
sincronizar os dois lados".
- Causa do `login_required`: Escalonador (`/api/settings/publication-scheduler`,
  member), Site/App (`/api/admin/destinations-health`, member) e Consumo de
  IA (`/api/admin/ai-usage`, admin) são as rotas que exigem sessão de
  colaborador Hatchable; reload perdia a sessão e o erro cru aparecia.
- Correção sem afrouxar segurança (access member/admin intactos no
  servidor): `fetchProtected` detecta 401 `login_required`, restaura a
  sessão uma vez pelo `login_url` oficial da plataforma guardando a aba de
  retorno; se já tentou há menos de 5 min, mostra botão "Entrar" claro +
  "Tentar novamente" (`loginGateHTML`), nunca o erro cru. Reload volta à
  aba guardada.
- Responsivo: breakpoint único de 900px (antes drawer 850 × menu/inert
  900 deixava a faixa 851–900 quebrada), menu recolhível com shade,
  alvos de toque de 44px, `overflow-x` contido, tabelas com rolagem
  própria, grids/métricas colapsando em celular.
- 25 abas reconferidas: nenhuma função removida, cada uma na sua aba,
  selos pelo status real, confirmações nas ações que enviam/publicam/geram.
- Arquivos: `public/radar.js`, `public/radar-panel-v6.css`,
  `pages/index.js` (cache-bust), `tests/menu-destinos-site-app.test.mjs`.
- Coleta/publicação seguem desligadas; nada enviado.

## Correção mobile sistêmica (2026-12-27, print do Emerson)
- Motivo: no celular, o card "Gerar links em lote — Shopee" espremia o
  texto em 54px ao lado do botão; Emerson: "Não só esse tem um monte
  assim". Causa: regra antiga `.row{grid-template-columns:54px 1fr}` em
  <=600px, pensada para miniatura+texto; sem miniatura, texto caía na
  coluna estreita e `.grow b` cortava o título com ellipsis.
- Auditoria medida em viewport 390px nas 25 abas (antes): Ofertas
  (título cortado, texto em 54px/383px de altura), Integrações (texto
  em 37px, títulos cortados), Escalonador (título em 25px), tabelas de
  760px (Telegram, WhatsApp, Tráfego, Segurança), gráfico de 30 dias
  estourando (Relatórios).
- Correção na fundação `public/radar-panel-v6.css` (<=640px), sem
  remendo por tela: `.row`/`.integration` flexíveis com quebra,
  `.grow` com base mínima de 220px, botão/ações em largura total,
  título sem ellipsis, cabeçalho de seção empilhado, tabela com
  min-width 560px + sombra de rolagem, gráfico rolável contido, selo
  longo quebra linha. `pages/index.js`: versão do CSS
  `20261227-mobile-sistemico-v7`.
- Apoio do Gemini (API custom.gemini, camada gratuita,
  gemini-3.5-flash-lite): revisão dos padrões de correção; seletores
  genéricos e breakpoint de 430px foram adaptados/validados no código.
- Verificação visual local (Chromium headless, servidor standalone com
  banco em memória): 25 abas em 360/390/430px sem overflow, texto
  espremido ou título cortado; linhas com dados simulados (oferta com
  miniatura/ações, fila, recorrência, backup, integração) idem.
- Nenhuma função removida; coleta/publicação seguem desligadas.
