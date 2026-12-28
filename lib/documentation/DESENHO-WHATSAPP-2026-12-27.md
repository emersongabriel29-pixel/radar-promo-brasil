# Desenho WhatsApp — inventário, prévia, ritmo, consentimento, dedup, canário (27/12/2026)

Autorização Emerson: útil que ajude no WhatsApp pode incluir, inclusive
painel; olhar o todo, confirmar com Pikachu. **Contenção piloto mantida**
até go separado dele. Nada enviado, nada religado, nenhuma função sai.
WhatsApp segue automático + avulso como os outros canais quando abrir.

## Peças (`lib/whatsapp-design-core.js`, núcleo puro, só desenho/prévia)

1. **Inventário de destino**: tipo (GROUP ponte / CHANNEL API /
   COMMUNITY e outros sem entregador, nunca enfileiram), ativo, ID,
   lista piloto e código de contenção — sem prometer entrega.
2. **Prévia de mensagem**: texto exato marcado `[PRÉVIA — nada enviado]`,
   mídia inválida cai pra texto (decisão Emerson), sem link inventado.
3. **Ritmo seguro (desenho)**: 1/destino/dia (metade do piloto Telegram),
   espaçamento mínimo 4h, silêncio 21:30–06:30 America/Sao_Paulo.
   Soma aos tetos/freio da porta única, não substitui.
4. **Consentimento**: registro próprio com permissão de postar; opt-out
   vence, expiração barra, sem registro não avança.
5. **Supressão de duplicada**: mesma oferta canônica + destino em 7 dias
   não repete.
6. **Canário separado**: destino de teste fora da lista piloto, só dado
   sintético rotulado, nunca conta como entrega real nem libera canal.

## Efeitos no todo

Contenção é a primeira porta em `evaluateWhatsappDesign`; consentimento,
duplicada e ritmo só depois dela. Ranking/fila/freio/tetos/DISPATCHING
intocados. Abrir exige, juntos: go Emerson, destino válido na lista
explícita, conexão/permissão verificada, tetos contando o destino,
confirmação + idempotência no avulso. Sem QR não oficial, sem contratar
plataforma (orçamento R$ 0), custo em papel antes de qualquer número.

Testes: `tests/whatsapp-design-2026-12-27.test.mjs`.
