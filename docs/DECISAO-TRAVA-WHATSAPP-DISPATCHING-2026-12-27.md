# Decisão 27/12/2026 — trava dura WhatsApp manual + DISPATCHING block

> **Faixa de superado (28/12/2026):** Superado em parte no mesmo dia: a trava dura do manual WhatsApp foi substituída pela contenção piloto (PACOTE-STITCH, 27/12). O DISPATCHING block deste documento continua vigente.

Emerson decidiu: "Trava manual WhatsApp e bloqueia DISPATCHING velho".

## WhatsApp manual (J5)
- Trava dura: `isWhatsappManualLocked` retorna sempre `true`; nenhum valor
  de `radar_whatsapp_manual_locked` (incl. `false`) destrava.
- Manual e recorrência WhatsApp recusados 423 `WHATSAPP_MANUAL_LOCKED`,
  nada enfileira. Função continua visível no painel; automático e
  Telegram intactos. Reabrir exige nova decisão de Emerson + código.

## DISPATCHING velho (J6)
- Rechecagem em `block` fixo: `parseDispatchRecheckConfig` retorna
  sempre `block`; `off`/`observe`/ausente não afrouxam.
- Antes do envio (Telegram e WhatsApp Channel), oferta com preço
  oficial >24h, vencida nas 48h, nunca revalidada ou fora de
  APPROVED/PUBLISHED não entrega: volta a RETRY em 1h sem gastar
  tentativa, erro `DISPATCH_RECHECK_STALE`. Mensagem sem oferta não
  é bloqueada. Fresca (oficial ≤24h) entrega normal.

## Verificação
Modo seco, sem religar coleta/publicação, sem envio real, sem IA paga.
Testes focados `bloqueadores-j4-j5` + `bloqueadores-j2-j6-j10`.
Rollback: reverter o commit nos dois ambientes conferindo hashes.
