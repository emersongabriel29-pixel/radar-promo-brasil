# Segurança — Fase 1 (Frente C), 2026-12-25

Correções seguras e compatíveis com o runtime Hatchable (isolated-vm), a partir
da auditoria 360 de 2026-12-25 (achados F1–F4). Base: GitHub `main` `d0c7b72`.
Sem commit/push/deploy nesta frente; integração e sincronização Hatchable ↔
GitHub ficam com o coordenador. Nenhum SQL foi executado; Supabase segue
pausado e `supabase_db_enabled` não foi tocada.

## O que foi aplicado

### 1. safeUrl no front (F3, parcial)
`esc()` escapa HTML mas não valida esquema: `javascript:`/`data:` em registro
legado/importado virava XSS ao clique. Novo `safeUrl()` (só HTTPS externo sem
credenciais, caminho da própria origem e `blob:` da própria origem) aplicado a
todos os `href`/`src` dinâmicos de `public/radar.js` (produto, afiliado,
imagem, mídia gerada, portal, Lomadee, Collshp, vitrine pública),
`window.open` de afiliado e `location.href` de autorização OAuth
(Magalu/n8n/Mercado Livre). Mesmo helper em `public/affiliate-intelligence.js`,
`public/share-import.js` (preview), páginas inline `estudio-videos`,
`radar-video-ia`, `shopee-video-rascunhos`; `public/vitrine.js` passou a
rejeitar credenciais embutidas. Os 91 `innerHTML` não foram reescritos: a
defesa continua sendo `esc()` + agora validação de esquema nos pontos de URL.

### 2. SSRF viável no runtime (F2, parcial)
`lib/security.js` ganhou helpers puros (sem `node:*`, seguros no isolated-vm):
- `publicHttpsUrl()`: `httpsUrl()` central (HTTPS, sem credenciais, bloqueia
  IP literal/legado, localhost e sufixos internos) + porta padrão obrigatória.
- `fetchPublicHttps()`: redirect manual, cada salto revalidado, máx. 3 saltos,
  timeout por salto via `AbortSignal.timeout`.
- `lib/offer-images.js` (`cacheOfferImage`): antes aceitava qualquer
  `https://` (inclusive `https://127.0.0.1`) com `redirect:'follow'`; agora
  valida com `publicHttpsUrl`, revalida redirects e impõe teto de 8 MB em
  streaming (antes lia o corpo inteiro antes de conferir o tamanho).
- `api/extension-offers.js` e `api/extension-offers-preview.js`: validadores
  locais fracos substituídos pelo `httpsUrl()` central.
- `api/integrations/admitad.js`: bloco duplicado de feed ganhou
  `redirect:'error'` (o bloco alcançável já tinha; host já era allowlist
  `*.export.admitad.com` com upgrade para HTTPS).

O que **só a plataforma/standalone garante** (não resolvido aqui): resolução
DNS e DNS rebinding — o pinning de `lib/network-guard.js` usa
`node:https`/`node:dns`, rejeitados pelo isolated-vm, e por isso
`lib/media.js`/`lib/monitoring.js`/`lib/network-guard.js` diferem por design
entre GitHub (standalone) e Hatchable (fetch). Em produção a defesa é
validação de URL/host literal + redirect revalidado + o egress proxy da
Hatchable (documentado no repo como bloqueando redes privadas/reservadas,
sem evidência versionada da garantia). Confirmar a política de egress com a
Hatchable continua sendo a pergunta que decide a gravidade de F2.
`lib/telegram.js` segue com `redirect:'follow'` — fora desta frente
(Frente A); `api/ai/media.js`, `vision-review` e `video-studio/image` já
usavam redirect manual com allowlist.

### 3. Headers/CSP nas páginas (F1, parcial)
Não havia ponto central: cada `pages/*.js` montava a resposta. Novo
`applyPageSecurityHeaders(res)` em `lib/security.js`, chamado nas 9 páginas:
`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` e
CSP **compatível** (`object-src 'none'`, `base-uri 'self'`,
`form-action 'self'`, `frame-ancestors 'self' https://hatchable.com
https://*.hatchable.com` preservando o embed observado em produção; sem
`X-Frame-Options`, que quebraria esse embed). Como ainda há script/style
inline (páginas de vídeo) e `style=""` no painel, a CSP aplicável mantém
`'unsafe-inline'` em script/style — igual à do standalone — e a CSP estrita
(sem `unsafe-inline`, com `script-src-attr 'none'`/`style-src-attr 'none'`)
vai em `Content-Security-Policy-Report-Only`: não bloqueia nada, só registra
violações até as páginas inline migrarem. HSTS/COOP seguem com
plataforma/standalone. Pendência: respostas JSON de `api/` não têm ponto
central (131 handlers); headers de API e CSP estrita aplicável ficam para
etapa própria com e2e. Se a Hatchable sobrescrever headers do handler, o
coordenador deve confirmar no deploy (curl nas páginas) — comportamento não
verificado nesta frente.

### 4. Rate limit (F1, parcial)
Mecanismos existentes: limiter do standalone (`server.js`, não roda em
produção), contagem no banco na extensão (30/min) e cooldowns de provedor.
Novo `createKeyedRateLimiter()` em `lib/security.js` (memória, por chave,
sem Express) aplicado a `api/extension-offers-preview.js` — rota pública com
token que abre sessão de browser e não tinha limite: 10/min por token, com
`Retry-After`. Em runtime serverless o estado é por instância aquecida:
defesa em profundidade, não garantia global. Rate limit global das rotas
públicas/IA e do webhook Mercado Livre (F8) depende de mecanismo da
plataforma ou contador compartilhado — pendência documentada, sem inventar
limite que quebre vitrine/feed legítimos.

### 5. RLS Supabase (F4) — preparado, não aplicado
Verificado: nada executa `supabase/migrations/` automaticamente (sem
`config.toml`, sem workflow, deploy Hatchable não roda migrações Supabase).
Criada `supabase/migrations/20261225120000_rls_deny_by_default.sql`,
marcada **NÃO APLICADO**: habilita RLS em todas as tabelas de
`public`/`private` (loop idempotente, sem enumerar nomes), revoga grants de
`anon`/`authenticated` (tabelas/sequências/funções), default privileges
negando tabelas futuras e **nenhuma policy permissiva**. Sem `FORCE` de
propósito, para não bloquear a conexão server-side dona das tabelas.
Motivo de não haver policy `authenticated`: não existe vínculo
`auth.uid()` (Supabase Auth) ↔ `accounts.owner_member_id` (id da Hatchable);
policy tenant-aware agora seria incorreta. Acesso legítimo continua
server-side (bridge HMAC / `service_role`, que bypassa RLS por desenho);
`service_role` nunca vai para client.

Pré-condições antes de aplicar (qualquer uma faltando = não aplicar):
1. decisão explícita de banco principal — nunca ligar `supabase_db_enabled`
   antes do roteamento completo (132 arquivos importam `db` direto:
   split-brain);
2. reconciliação Hatchable × Supabase (docs falam 68 tabelas; o repo tem 78
   `CREATE TABLE` em `migrations/` — inventário real só com o projeto ativo);
3. confirmar que `SUPABASE_DB_URL` da bridge usa papel com `BYPASSRLS` ou
   dono das tabelas, senão RLS sem policy bloqueia a própria bridge;
4. backup dos dois lados, teste em branch/transação com rollback e as
   consultas de verificação no fim do arquivo SQL.

## Testes
Novo `tests/security-url-headers.test.mjs` (9 casos): esquemas/hosts
bloqueados, porta padrão, redirect para destino interno bloqueado sem buscar,
limite de saltos, headers/CSP, todas as páginas com headers, rate limiter e
contrato `safeUrl`/RLS. Resultado local: 9/9. Baseline conhecida da suíte:
159/170 (11 falhas pré-existentes, incluindo CSP estrita cobrada por
`tests/security.test.mjs` — esta frente não afrouxa nem apaga esses testes;
a CSP estrita segue pendente de migração das páginas inline). Suíte completa
não foi rodada nesta frente (sem `node_modules` no clone; outras frentes
editando o mesmo repo).

## Pendências (documentadas, não aplicadas)
- CSP estrita aplicável: migrar script/style inline das páginas de vídeo e
  `style=""` do painel; depois promover a report-only e fechar os testes F5.
- Headers nas respostas `api/` e rate limit global/público: mecanismo da
  plataforma ou contador compartilhado; confirmar garantias da Hatchable
  (cookie SameSite, egress, rate limit, headers) e registrar.
- SSRF/DNS rebinding em produção: depende do egress da plataforma.
- `lib/telegram.js` `redirect:'follow'` (Frente A).
- RLS: aplicar só após as pré-condições acima; policies tenant-aware só
  após existir mapeamento de identidade Supabase Auth.
- Bloco duplicado inalcançável de `product_feed` em `admitad.js`: remover
  em limpeza própria.

## Rollback
Reversão de código apenas (nenhum dado/banco tocado): desfazer os arquivos
desta frente. A migração RLS não foi aplicada, então não há rollback de
banco; se um dia aplicada, reverter exige decisão explícita (desabilitar RLS
e/ou regrant) registrada aqui.
