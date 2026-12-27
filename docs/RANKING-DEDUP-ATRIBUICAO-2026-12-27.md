# Ranking, dedup entre fontes e atribuição — 2026-12-27

Frente disjunta ranking/dedup/atribuição (autorização de Emerson
"100% full trio" 2026-12-27 18:49; decisão sobre comissão 18:54).
Coleta/publicação continuam desligadas; nada foi enviado. Modelo
automático preservado: sem avaliação humana, sem limiar comercial
(score/desconto/comissão mínimos proibidos), nenhuma função removida.

## 1. Ranking composto sem viés de campo ausente (`lib/publication-priority.js`)

Antes, sinal ausente valia 0 na maioria dos componentes: a fonte que não
fornece o campo era punida como se o sinal fosse ruim.

- Shopee grava `original_price=NULL`/`discount_percent=0` por desenho
  (não fabrica preço original): desconto valia 0 sempre.
- AliExpress ganhava os 3 pts de "Choice" por `_radar_choice_count`,
  que é contagem de variantes de SKU, não o selo Choice.
- Lomadee/Mercado Livre sem linha de discovery perdiam até ~35 pts.
- Desconto e histórico contavam duas vezes (dentro do `radar_score` e
  como componentes próprios).

Agora: ausente = neutro (rating 55, vendas 40, loja oficial 40,
desconto 40, histórico vazio 25, Choice 40, origem BR 40, marca 40);
conhecido-ruim continua baixo (rating 1 = 20, vendas 0 conhecidas = 0,
desconto 0 conhecido = 0, origem estrangeira conhecida = 0). Choice só
com sinal real (`isChoice`/`is_choice`/`product_tag`).

### Comissão fora do score (decisão de Emerson, 2026-12-27 18:54)

Comissão não promove oferta pior: saiu do composto (peso 5% → 0,
redistribuído proporcionalmente com arredondamento inteiro) e entra só
como **último desempate**, depois de score e idade
(`compareQueueCandidates`, claim e `ORDER BY` do seletor). Na atribuição
entre duplicatas do mesmo produto canônico, o link com comissão válida
continua preferido — isso não promove oferta pior.

### Pesos antes → depois (soma 100)

| componente | antes | depois |
|---|---|---|
| radar | 25 | 28 |
| rating | 20 | 23 |
| vendas | 12 | 17 |
| loja oficial | 10 | 11 |
| desconto | 12 | 8 |
| histórico de preço | 10 | 7 |
| comissão | 5 | 0 (só desempate) |
| Choice (selo real) | 3 | 3 |
| origem BR | 2 | 2 |
| marca | 1 | 1 |

Piso tudo-ausente: 21,75 → 41,00.

### Exemplos numéricos (sintéticos, mesmo produto)

Radar 60, rating 4,8, 5.000 vendas, comissão 8% quando a fonte fornece:

| fonte | antes | depois |
|---|---|---|
| Shopee (sem preço original, discovery completa) | 56,23 | 71,36 |
| AliExpress (variantes SKU, sem selo Choice) | 53,48 | 63,81 |
| AliExpress (selo Choice real) | 53,48 | 65,61 |
| Lomadee (sem discovery) | 34,75 | 49,15 |
| Mercado Livre (sem discovery, sem original) | 28,75 | 48,35 |

O gap ML × Shopee cai de 27,48 para 23,01; o restante é sinal real que
a Shopee fornece e o ML não (rating/vendas/loja/BR), não punição por
campo ausente. Espelho JS exato do SQL:
`publicationPriority()`/`publicationPriorityComponents()`.

## 2. Dedup entre fontes + atribuição (`lib/canonical-dedup.js`)

A mesma promoção vinda de duas fontes (ex.: Lomadee trazendo o produto
da Shopee com outro link/comissão) publica só pela variante
representante no ciclo; as demais são seguradas com motivo
`DUPLICATE_CANONICAL_HELD`, ficam PENDING e reranqueiam no ciclo
seguinte. Nada é apagado/mesclado no banco; o grupo canônico preserva
variantes, fontes, links, SubIDs, comissão, preços, histórico,
fingerprint e `canonical_offer_id`.

Identidade a partir dos campos reais (`offers.title/current_price`,
`brand_name` da discovery): marca + tokens de modelo ("buds 6" →
`buds6`) + tokens significativos + discriminadores de variante
(capacidade/tamanho/voltagem). Agrupamento por similaridade de título
(Jaccard ≥ 0,7, mesma marca/variante, modelos cruzando) e tolerância de
preço de 15% (preço mais distante = outra promoção). Título genérico
sem sinal suficiente não dedupa (falso positivo é pior que duplicata).

Atribuição (quem publica): 1) fonte oficial + comissão válida + link
https; 2) qualquer fonte com comissão válida; 3) fonte oficial;
4) qualquer link. Dentro do tier: maior comissão, menor preço, maior
prioridade, mais antiga. O representante pode ir a vários destinos
(roteamento existente); duplicata da mesma promoção em destinos
diferentes no mesmo ciclo, nunca. Ligação em `planEnqueue`
(`lib/queue-core.js`) com candidatos carregando título/preço/marca/
comissão a partir do seletor (`lib/autopilot.js`).

## 3. Desempate de idade consistente

Seletor e claim já desempatavam pela oferta mais antiga; o
`planEnqueue` desempatava pela mais recente. Agora os três concordam:
tier → score → mais antiga → comissão (último) → chave. De quebra, o
`ORDER BY` do seletor repetia o alias `publication_priority` dentro de
expressão (erro 42703 no Postgres, pré-existente no HEAD); agora repete
a expressão do ranking.

## 4. Diversidade que morde no piloto

Antes o teto era metade da profundidade da fila (56/2 = 28/fonte/
categoria), inútil na escala do piloto (2/destino/dia, 16/dia). Agora o
teto é proporcional à janela que publica
(`selectionWindowPerDestination`; piloto = `maxPerDestinationDay` = 2 →
teto 1/fonte/categoria na 1ª passagem) e os contadores nascem semeados
com a composição já enfileirada (`queueComposition` em
`lib/queue-health.js`). A 2ª passagem continua preenchendo tudo: nada
trava o preenchimento do freio.

## 5. Evidência por fonte (`lib/ranking-evidence.js`)

`summarizeSelectionBySource(rows)`: por fonte, candidatos, aceitos,
taxa de aceitação, participação entre candidatos × aceitos
(`representationRatio` > 1 sobrerrepresentada, < 1 sub-representada) e
distribuição de score (min/p25/mediana/média/p75/max). Só leitura, não
inventa dado; `selectionEvidenceSql()` é a consulta de evidência
parametrizada por `account_id` (não executada aqui). É relatório para
enxergar viés, não gate.

## Testes

`tests/ranking-dedup-atribuicao.test.mjs` (dados sintéticos rotulados),
incluindo a prova de que oferta pior com comissão maior não passa na
frente e de que a comissão só desempata após score e idade. Asserções
atualizadas: desempate antigo em
`tests/queue-fila-timeout-freio-alerta.test.mjs`, contrato do seletor em
`tests/modelo-automatico-selecao.test.mjs` e
`tests/bloqueadores-j2-j6-j10.test.mjs`.

## Lacunas / riscos

- Dedup é no ciclo de seleção, não consolidação persistente no banco
  (`canonical_offer_id` continua como está); duplicata segurada volta no
  ciclo seguinte e pode publicar se o representante sair de cena —
  comportamento desejado, mas não há memória entre ciclos.
- Similaridade de título pode errar nos dois sentidos em títulos muito
  curtos/genéricos; por isso o corte de sinal mínimo e a tolerância de
  preço. Evidência por fonte (item 5) é o instrumento para calibrar.
- Comissão do candidato vem da discovery mais recente da oferta; oferta
  sem discovery entra no desempate/atribuição como comissão ausente.
- `docs/INDICE.md` e `docs/CONTROLE-DE-MUDANCAS.md` estavam com outra
  frente no worktree; registrar esta entrada na integração.
- Sem commit/push/deploy por instrução da tarefa; sincronização
  Hatchable ↔ GitHub pendente da integração do trio.
