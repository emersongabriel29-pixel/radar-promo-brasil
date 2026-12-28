# Estado do piloto — 28/12/2026

- Hatchable Radar Promo Brasil: **v731 live** (desde 28/12/2026).
  GitHub principal em `f9fcc3e` (28/12/2026). Sincronização só vale com
  hash conferido nos dois lados.
- **Coleta e publicação desligadas.** Nada foi enviado. Religar só no
  100%, no final, em etapa separada, com ordem nova e explícita de Emerson.
- **Piloto Telegram: NO-GO** (veredito registrado em 28/12/2026).
  Documentos de 26–27/12 que leem "piloto aprovado/pronto sem envio"
  são anteriores ao veredito e não devem ser citados como go.
- Desenho do piloto quando houver go: 2/turno e 2/destino/dia em 8
  destinos Telegram, pela porta única de política; freio 56/destino e
  672 total; preço oficial ≤24h no envio (manual ML 48h no catálogo,
  nunca rotulado oficial); expiração 48h sem revalidação; DISPATCHING
  block; comissão só último desempate; mais vendidas primeiro, sem
  limiar fixo; WhatsApp contido (lista vazia + abertura fechada =
  0 destinos válidos), com go/no-go próprio e separado.
- Mercado Livre está **dentro** do piloto, sem coletor automático de
  ofertas (preço 403 na API); via real atual é a lane manual `meli.la`
  de 28/12. Gap de ranking corrigido no sintético (Shopee 62,52 ×
  ML 60,52); prova em shadow por fonte ainda pendente.
- Backup de crons de 03/12 é registro histórico neutralizado em
  `lib/documentation/HATCHABLE-CRON-BACKUP-2026-12-03.txt`, **não**
  instrução de restauração; a cópia que morava em `public/` foi removida
  nesta reconciliação, sem perda de conteúdo.

## P0 abertos para qualquer go (fechar com prova datada, não por documento)

1. destino seguro do primeiro envio controlado;
2. segredos do worker ou caminho independente provado;
3. contato e webhook ponta a ponta;
4. gate da versão atual com falhas nomeadas e PRs sem P0 fora da versão;
5. gap do Mercado Livre provado em paridade e shadow;
6. shadow limpo com pool viável por destino;
7. caminhos da porta única incluindo fallback de texto;
8. WhatsApp contido provado;
9. backup com escopo, imagens e sequência explicados.
