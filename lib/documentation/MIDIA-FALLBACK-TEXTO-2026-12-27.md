# Mídia inválida cai pra texto — decisão de Emerson (2026-12-27 22:04)

Autorização: Emerson, 2026-12-27 22:04 — "Mídia inválida cai pra texto", resolvendo o conflito com a Regra Master §17.5 registrado no trio 100% (v722, GitHub `1f35dcc`).

## Comportamento anterior / novo
- Antes (v722): mídia inválida barrava a oferta em todos os caminhos; permanente → FAILED terminal; transitório → RETRY teto 3 → FAILED.
- Agora: mídia inválida/ausente cai pra texto pela porta única (`lib/policy-gate.js`, código `POLICY_ALLOWED_MEDIA_TEXT_FALLBACK`). Permanente → fallback imediato. Transitório → retry de mídia com espera (15min/1h) e teto de 3 tentativas antes do fallback (`planMediaFailure` → `TEXT_FALLBACK`).
- Campos do fallback: somente oferta atual revalidada (`validateTextFallbackFields`: título, preço >0, afiliado/cupom HTTPS) e preço oficial ≤24h (DISPATCHING block). Mensagem reconstruída na entrega (`formatPromo`); texto/link herdados nunca usados. Sem campo válido → FAILED terminal registrado.
- Registro: `MEDIA_TEXT_FALLBACK_*` em `activity_log` via `recordPolicyDecision` em todos os caminhos.
- Tetos/freio/contenção WhatsApp/idempotência inalterados e valendo no fallback.
- Instagram: API oficial exige imagem; sem mídia válida → FAILED registrado `MEDIA_TEXT_FALLBACK_UNSUPPORTED_INSTAGRAM`. Facebook: post só texto via `/feed`. Criação rápida: imagem opcional.

## Arquivos
`lib/media-policy.js`, `lib/policy-gate.js`, `lib/autopilot.js`, `lib/social-autopilot.js`, `api/jobs/telegram.js`, `api/jobs/whatsapp-channel.js`, `api/n8n/bridge.js`, `api/batches.js`, `api/data.js`, `api/social/autopilot.js`, `tests/policy-gate-2026-12-27.test.mjs`, Regra Master §17.5, controle de mudanças e índice (+ espelhos em `lib/documentation/`).

## Riscos / rollback
Texto sem imagem pode converter menos; é a decisão registrada. Nenhuma função removida, coleta/publicação desligadas, nada enviado, sem IA paga. Rollback: reverter o commit nos dois ambientes conferindo hashes.
