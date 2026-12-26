# Segurança/qualidade — Fase F (2026-12-26)

Autorização: Emerson, programa completo de recuperação em 2026-12-26
(religar só no fim, orçamento R$ 0, Hatchable↔GitHub sincronizados).
Base: GitHub main 9683f54 / Hatchable v688.

## CSP estrita aplicável (saiu do report-only)

- `script-src 'self'` + hashes SHA-256 dos 3 blocos inline estáticos
  restantes (estudio-videos, radar-video-ia, shopee-video-rascunhos);
  nenhum `'unsafe-inline'` em script. `script-src-attr 'none'`.
- `style-src-elem 'self'` + fontes + hashes dos 4 `<style>` inline
  (os 3 acima + links). Handlers inline do painel (`onclick` em
  pages/index.js) migrados para `data-action` (delegação já existia).
- share-import: CSS e registro de service worker externalizados
  (public/share-import.css; sem script/style inline).
- Resíduo único e documentado: `style-src-attr 'unsafe-inline'`, porque
  o painel gera `style=""` em strings de innerHTML (36 em
  public/radar.js, larguras dinâmicas) e há `style=""` fixo nas páginas.
  Atributo de estilo não executa script. A meta
  `style-src-attr 'none'` roda em report-only para medir a migração
  para classes/CSSOM — próximo passo, sem prazo forçado.
- `tests/csp-fase-f.test.mjs` recalcula os hashes: editar bloco inline
  sem atualizar lib/security.js reprova no CI antes de quebrar página.
- Headers de página ganham `X-Permitted-Cross-Domain-Policies: none`.
  HSTS/nosniff/Referrer-Policy já vinham da plataforma + handler; COOP/
  CORP não aplicados às páginas/mídia para não quebrar embed Hatchable
  nem prévia social cross-origin (decisão registrada, não esquecimento).

## Rate-limit nas rotas públicas restantes

Limitador por IP (primeiro X-Forwarded-For), por instância aquecida —
defesa em profundidade, não garantia global (mesma ressalva da Fase 1):
storefront 120/min, offers-feed 120/min, ai/card 120/min,
public/media e public/social-image 240/min, mercadolivre/notifications
300/min (F8 da auditoria: ML não assina; limite generoso contém forja
sem bloquear rajada legítima). Webhooks assinados (Telegram, n8n
bridge, WhatsApp clone) ficam sem limitador de aplicação: a assinatura
é a barreira e limitar poderia derrubar entrega legítima em rajada.

## Testes como gate de CI (catraca de baseline)

- Baseline real medido com dependências instaladas (`npm ci`): antes da
  Fase F, 326/332 — 2 falhas eram a CSP desejada pelos testes e não
  emitida pelo código (corrigidas aqui), 4 pré-existentes de fluxo.
  As "11 falhas" locais anteriores eram pacotes ausentes sem
  node_modules (@electric-sql/pglite, hatchable), não falhas de código.
- Depois: 332/336; restam as 4 conhecidas, listadas com causa em
  tests/known-failures.json.
- `scripts/test-gate.mjs` (`npm run test:gate`): reprova se surgir
  falha fora da lista ou o total passar do baseline; avisa quando um
  conhecido passar (remover da lista — baseline só encolhe).
- CI separado em jobs test (build + gate), audit e e2e (needs test),
  para uma falha de audit/e2e não mascarar o gate de testes.

## PRs e branches — inventário, nenhuma exclusão

- 56 PRs abertas (35 draft, 21 ready; última atualização: 36 em
  out/2026, 17 em nov/2026, 3 em dez/2026; a mais nova é a #231,
  Supabase wave 1, 04/12) e 236 branches (235 + main; 56 com PR aberta,
  179 sem PR).
- A main tem só 6 commits (histórico truncado na reconciliação
  d0c7b72): nenhuma branch é ancestral da main, então "já mergeada" não
  é comprovável por ancestralidade e conteúdo das branches não está na
  main por árvore idêntica. Sem evidência forte, nada foi fechado nem
  apagado nesta fase.
- Únicos duplicados prováveis (mesmo SHA, dois nomes):
  fix/dependency-security-validation = fix/telegram-hardening-validation
  (e60fdfe; são cabeças das PRs #109/#108 — apagar fecharia PR) e
  fix/scheduler-budget-publication-safety-final-20261107 =
  ...-verified-20261107 (85130b3; sem PR). Candidatos a apagar um nome
  de cada par, decisão do Emerson.
- Isoladas intocadas: codex/cupom-radar-prototype e
  codex/radar-video-ia-runway-20261018 (esta é a PR #88).
- Limpeza reversível proposta (aguarda decisão): para branches sem PR
  anteriores a dez/2026, criar tag `archive/<branch>` no mesmo SHA e só
  então apagar a branch — reversível a qualquer momento, sem perder
  commit. PRs draft de out/2026: fechar em lote só com lista aprovada.
