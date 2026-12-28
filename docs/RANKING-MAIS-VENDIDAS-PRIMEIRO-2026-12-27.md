# Ranking — mais vendidas primeiro, sem limiar fixo (2026-12-27)

Decisão de Emerson (22:53–22:54): limiar fixo de desconto/economia
(20% / R$ 20) **recusado** — "Mas assim sempre chamar primeiro as mais
vendidas". Autorização explícita de processar o código local v724 dada
em seguida ("Sim"). Coleta/publicação desligadas, nada enviado, sem IA
paga/Manus.

## Ordem de chamada (lexicográfica, todos os caminhos)
1. **Travas duras** de elegibilidade (inalteradas): preço oficial
   `OFFICIAL_API` ≤24h batendo com o atual, expiração 48h, link HTTPS,
   preço > 0, tier do freio. Inelegível não é chamado por vender muito.
2. **Vendas** (`sales_count` da descoberta): conhecida manda pelo número
   real, maior primeiro. **Desconhecida vale o neutro 99** (componente
   histórico 40 da escala log: 100001^0,4 − 1 ≈ 99), nunca zero — fonte
   que não reporta vendas (Mercado Livre, Lomadee) não é enterrada
   abaixo de venda conhecida baixa, e best-seller conhecido continua na
   frente dela.
3. Score composto renormalizado (v724, inalterado) + aging PENDING
   teto +3.
4. Idade (mais antiga primeiro).
5. **Comissão só como último desempate** (peso 0, decisão 18:54).

Sem limiar comercial: venda baixa, desconhecida ou desconto zero
continuam elegíveis, entram na fila se couberem no freio e reranqueiam
— ordenação, nunca rejeição (Regra Master).

## Onde vale
- Seletor SQL do autopilot (`lib/autopilot.js`): `ORDER BY
  COALESCE(d.sales_count, 99) DESC, score+aging DESC, … comissão DESC
  NULLS LAST, id ASC`; candidato carrega `sales_count` pra fila.
- Fila (`lib/queue-core.js`): `compareQueueCandidates` e
  `selectClaimCandidates` — tier, vendas, prioridade, idade, comissão.
- Claim Telegram/WhatsApp Channel/ponte n8n/agendadas
  (`api/jobs/telegram.js`, `api/jobs/whatsapp-channel.js`,
  `api/n8n/bridge.js`, `api/jobs/hourly.js`): mesma ordem SQL.
- Shadow run (`lib/ranking-shadow.js`): vencedores mostram
  `sales_count`; diversidade proporcional ao piloto segue como
  restrição de janela existente (1ª passagem), 2ª passagem preenche.

## Gap entre fontes
Score não mudou: equivalente sintético Shopee 62,52 × ML 60,52, gap
**2,00 ≤ 2** (teste). A ordem chama o best-seller conhecido primeiro;
ML sem vendas reportadas fica no neutro 99, à frente de venda conhecida
≤98 e atrás de best-seller — sem punição estrutural de fonte.

## Arquivos
`lib/publication-priority.js` (`salesOrderValue`/`salesOrderSql`/
`UNKNOWN_SALES_ORDER_VALUE`), `lib/queue-core.js`, `lib/autopilot.js`,
`lib/ranking-shadow.js`, `api/jobs/telegram.js`,
`api/jobs/whatsapp-channel.js`, `api/n8n/bridge.js`,
`api/jobs/hourly.js`, `tests/ranking-dedup-atribuicao.test.mjs`
(+3 testes), este doc + espelho `lib/documentation/`, índices e
controle dos dois lados. Sem migração, sem cron novo, sem segredo.

Rollback: reverter o commit nos dois ambientes conferindo hashes.
