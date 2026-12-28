# Ranking — gap Mercado Livre corrigido (2026-12-27)

Decisão de Emerson (22:44): **ML dentro do piloto, corrigir o gap de 23
antes do go.** Coleta/publicação desligadas, nada enviado, sem IA paga.

## Decomposição do gap (mesma oferta sintética, radar 60)
Shopee 71,36 x ML 48,35 = 23,01: rating 9,43 + loja oficial 6,60 +
vendas 5,77 + origem BR 1,20. Era a fonte que reporta campos ganhando
contra a que não reporta (ML sem discovery), não qualidade da oferta.

## Modelo novo (`lib/publication-priority.js`, JS = SQL)
- Travas duras de elegibilidade (preço oficial <=24h, 48h, link HTTPS,
  preço > 0) fora do score; score nunca rejeita elegível.
- Núcleo universal renormalizado sobre conhecidos: radar 28, desconto 8,
  histórico 7, marca 1. Ausente sai do numerador e do denominador.
- Enriquecimento renormalizado sobre conhecidos: rating 23, vendas 17,
  loja oficial 11, Choice 3, BR 2. Sem conhecido = núcleo.
- Ajuste de enriquecimento: 10% da diferença, teto +-2 pontos.
  Impulso positivo exige cobertura (peso conhecido) >= 70 — anti-jogo
  de enriquecimento esparso. Penalidade conhecida teto -2.
- Piso sem bônus: nada conhecido = 35.
- Comissão peso 0, só último desempate após score e idade.
- Aging PENDING teto +3 em 48h (era +30), `lib/auto-selection.js`.
- Diversidade como restrição na janela do piloto (teto 1/fonte/categoria
  na 1a passagem, 2a preenche), `lib/queue-core.js` (já existente).
- Shadow run seco `lib/ranking-shadow.js`: vencedores, cobertura,
  distribuição de score/núcleo/ajuste e aceitação por fonte, sem
  enfileirar/aprovar/enviar.

## Números sintéticos depois
Shopee 62,52 | AliExpress SKU 60,92 | AliExpress Choice 60,92 |
Lomadee 58,24 | Mercado Livre 60,52. **Gap equivalente Shopee x ML =
2,00 (<= 2).** Coberturas: Shopee 82, ML 29.

## Riscos/limites
Enriquecimento real forte/ fraco move no máximo 2 pts entre fontes
(escolha deliberada anti-viés de fonte; dentro da fonte ordena perto do
empate). ML continua sem coletor de catálogo — ranking justo não cria
oferta ML; coleta é etapa separada com ordem de Emerson.
Rollback: reverter commit nos dois ambientes conferindo hashes.
