# Controle de mudanças e documentação obrigatória

## Regra permanente

Toda alteração no Radar Promo Brasil DEVE produzir uma atualização documental na mesma tarefa. Não existe exceção para “mudança pequena”, hotfix, refatoração, ajuste visual, alteração de prompt, troca de configuração, mudança de cron ou correção emergencial. Se a alteração não mudar o comportamento documentado, registrar no changelog técnico que a documentação funcional foi revisada e não exigiu mudança, explicando o motivo.

## Escopo obrigatório

Aplica-se a:
- código de frontend, backend, bibliotecas e rotas;
- contratos de API, payloads, validações e permissões;
- integrações, credenciais (somente nomes/escopos; nunca valores), webhooks e provedores;
- IA, prompts, modelos, fallback, classificadores e limites de consumo;
- banco, schema, índices, constraints, migrações e backfills;
- filas, workers, cron, recorrência, retries, idempotência e publicação;
- categorias, subcategorias, regras, palavras-chave e filtros;
- segurança, autenticação, autorização, privacidade e LGPD;
- interface, navegação, acessibilidade, assets e design system;
- testes, CI, dependências, hospedagem, deploy e rollback;
- a própria documentação.

## O que atualizar em cada mudança

1. Índice e documento de domínio afetado.
2. Registro de mudanças com data, motivação, arquivos/rotas/tabelas afetados e impacto.
3. Contrato operacional/API quando houver mudança de entrada, saída, permissão ou estado.
4. Banco/migração quando schema ou dados mudarem, incluindo estratégia de compatibilidade e rollback.
5. Integração quando mudar provedor, autenticação, endpoint, limites, status ou teste.
6. Operação quando mudar fila, cron, worker, retry, janela, limite ou recuperação.
7. Matriz de testes com testes executados, resultado real e itens não testados.
8. Estado de sincronização GitHub/Hatchable, commit, versão implantada e divergências.

## Registro mínimo por mudança

- Data/hora (UTC) e responsável/agente.
- Solicitação/objetivo e razão técnica.
- Fonte de verdade definida para a tarefa.
- Arquivos, rotas, componentes, tabelas, migrações e configurações afetados.
- Comportamento anterior e novo comportamento.
- Riscos, segurança, compatibilidade e impacto em dados.
- Testes executados e evidências; testes não executados e motivo.
- Deploy: não realizado/realizado, versão, commit e resultado.
- Sincronização: GitHub, Hatchable e estado comprovado.
- Rollback ou recuperação aplicável.

## Fluxo obrigatório

**Antes:** identificar projeto/repositório/branch; consultar commit GitHub e versão Hatchable; comparar arquivos relevantes; definir fonte de verdade; ler regras e documentação do domínio.

**Durante:** fazer mudança mínima e reversível; não sobrescrever divergências; preservar integrações e dados; não executar publicação real, gasto, migração destrutiva ou alteração de segredo sem autorização específica.

**Depois:** atualizar docs na mesma alteração; revisar diff; executar testes apropriados; dry-run; sincronizar explicitamente os arquivos documentais e de código; implantar apenas se autorizado; validar versão/commit e rotas; registrar evidências.

## Critério de conclusão

Uma alteração só pode ser marcada como concluída quando implementação, documentação e evidências estiverem coerentes. Se documentação foi atualizada mas os testes/deploy não foram executados, classificar como “documentado, não homologado”. Se Hatchable e GitHub divergirem, classificar como “documentação/código parcialmente sincronizados” e listar os arquivos.

## Integridade documental

- Não inventar endpoints, limites, respostas, estados, status de integração ou testes.
- Distinguir implementado, configurado, conectado, validado e homologado.
- Datar toda evidência; não reutilizar uma evidência histórica como prova atual.
- Nunca registrar tokens, cookies, chaves, segredos, dados pessoais ou payloads sensíveis.
- Documentação pública nunca deve conter detalhes operacionais privados, IDs de conta, tokens ou informações de segurança exploráveis.
- Alterações em documentos devem atualizar o índice e manter links válidos.

## Modelo de entrada no changelog

| Data UTC | Mudança | Escopo | Testes/evidência | GitHub commit | Hatchable versão | Estado |
|---|---|---|---|---|---|---|
| 2026-11-08 | Instituída política de documentação obrigatória e criada baseline documental | Governança/documentação | Inventário Hatchable v655; dry-run documental sem erros/avisos | A registrar após commit | v653 (sem deploy documental) | Em reconciliação |


## Regra Master de ofertas e fluxos ponta a ponta

A especificação normativa é [REGRA-MASTER-E-FLUXOS-PONTA-A-PONTA.md](./REGRA-MASTER-E-FLUXOS-PONTA-A-PONTA.md). Ela prevalece sobre instruções antigas de score mínimo, desconto mínimo, limite de publicações/dia, cooldown comercial ou filtros de categoria/+18. Score, desconto, comissão, avaliação, idade, categoria e confiança de IA são informativos; não podem descartar ou estacionar uma oferta.

A única limitação interna de processamento é a capacidade/quota real da hospedagem. Ao atingir o limite, persistir cursor/checkpoint, preservar o item e reagendar automaticamente em lotes, sem descarte e sem one-shot por oferta. Nenhuma oferta pode ficar sem causa, responsável e próxima ação. Falhas externas e requisitos técnicos devem ser registrados e recuperados sem inventar dados ou burlar políticas/autorização do provedor.

Toda alteração em regras de elegibilidade, classificação, descoberta, links, publicação, retries, cron ou dados deve atualizar a Regra Master e o documento do domínio na mesma tarefa. Não zerar backlog por atualização SQL em massa sem reconciliação, idempotência, checkpoint e rollback.

| 2026-11-08 | Regra Master e mapa dos fluxos ponta a ponta; identificação dos gates legados | Governança, descoberta, classificação, IA, links, autopilot, filas e entrega | Consulta read-only: 8.020 ofertas e filas por provedor; dry-run documental sem erros/avisos; nenhum teste funcional nesta etapa | 626a850a8a49b4a1f29c2646199bef4932b1c3c1 | v657 (publicação documental desta tarefa) | Documentado; implementação funcional e homologação pendentes |


| 2026-11-08 | Implementação inicial da Regra Master v1 | Elegibilidade, autopilot, entrega versionada, Shopee, Lomadee, AliExpress, Amazon, extensão e migração 066 | Dry-run Hatchable ok, 0 erros/avisos; testes unitários adicionados mas não executados; nenhuma mensagem manual enviada | commits sequenciais da implementação v1; consultar histórico GitHub main | draft para v659 | Código e documentação preparados; homologação real e reconciliação do backlog pendentes |


| 2026-11-08 | Ajustes finais da política Master v1: restrição externa AliExpress isolada, Shopee incompletos recuperáveis, helper e testes ampliados | Elegibilidade e retomada de descoberta | Dry-run Hatchable 0 erros/avisos; 4.036 ofertas elegíveis sem publicação identificadas em consulta read-only; nenhum worker ou envio manual acionado | commits finais em GitHub main; consultar histórico | draft para v659 | Pronto para deploy documental/funcional; testes npm e homologação externa ainda não executados |


| 2026-11-08 | Fallback de publicação textual sem imagem | Dispatchers Telegram e Canal do WhatsApp, entrega Master | Dry-run de deploy sem erros/avisos; nenhum dispatcher acionado manualmente | commits 9016ef3, 64dbf37, ba838c5 | draft para v659 | Código preparado; homologação real de canal pendente |


| 2026-11-08 | Fallback de texto após falha de mídia e correção de métrica do autopilot | Telegram, Canal do WhatsApp e métricas da fila | Dry-run sem erros/avisos; nenhum envio manual acionado | commits 53b871b, 3d31757, 84b5109, 2278ab3 | draft para v660 | Código preparado; validação real do canal aguarda operação programada |


| 2026-11-08 | Cadência contínua sem one-shot no fluxo de ofertas | Autopilot 15 min, extensão 15 min, Telegram 5 min, lote Telegram 10, mídia 2,5s | Dry-run de deploy sem erros/avisos; configuração DB interval=5/batch=10 confirmada; nenhum worker de envio acionado manualmente | commits f8f881c, cc32df4, 7e05e80, 79911ba, 926b25b, 6614dc3, f45489e, d28cc59 | draft para v661 | WhatsApp externo sem conexão/destinos; APIs externas ainda não homologadas ponta a ponta |


| 2026-11-08 | Cadência compatível com Free e wake-up central sem one-shot por produto | Autopilot cron horário, extensão minuto 50, Telegram cron horário + wake-up por lote; batch Telegram 12 | Dry-run aceitou cron horário e rejeita <1h no plano Free; scheduler DB interval=5/batch=12 confirmado | commits da configuração v661 no GitHub main | draft para v661 | Frequência limitada pelo plano Free; WhatsApp sem conexão e destinos ativos |


| 2026-11-08 | Reconciliação de 26 falsos duplicados e migração gradual de 2.329 publicações legacy | Migration 067, canonical_offer_id, status DUPLICATE_MERGED, restauração de 9 variantes e promoção Master por lote no Telegram | Consulta read-only confirmou 17 duplicatas exatas com canônico e 9 variantes únicas; 0 publicações nas duplicatas; 0 validation REJECTED após transação; dry-run sem erros/avisos | commit 1853074480a9e4e4e79b23f9f75734c4dfc2b4c8 e migration 067 | draft para v663 | Aguardando deploy v663; dispatch automático depende do cron/one-shot e conexão Telegram ativa |


| 2026-11-08 | Aumento do lote técnico do autopilot para 200 e dispatcher Telegram para 14 | lib/autopilot, cache de imagem, worker WhatsApp, settings de publicação | Dry-run anterior sem erros/avisos; configuração DB batch=14/interval=5 confirmada; sem alteração de filtro de elegibilidade | commits 04dae24a, fc1a1059, 7551724f | draft para v664 | Próximo deploy; homologação de WhatsApp bloqueada por ausência de conexão |


| 2026-11-24 | Adaptação visual do Radar Promo Ofertas inspirada no feed Pelando, sem copiar marca/código e mantendo ofertas exclusivamente pelas APIs do Radar | App Flutter, filtro de categorias da API, selo de cupom, CI Android, proxy `/api/offers` | CI geral do PR #216 aprovada: `npm run build`, `npm test`, `npm audit --audit-level=moderate` e `npm run test:e2e`; testes Flutter/build APK ainda não comprovados. Chamada diagnóstica ao proxy bloqueada por `429 usage_limit` antes do handler; sem GET 200 homologado | App commit `2410f24980a12bd30a96393335e2cc094d4b152d`; PR #216 mergeado em `c94b3600fd1ba76439bc12e229faff2cb9ff8989` | v674 (Radar Promo Brasil), v3 (Radar Promo Ofertas), sem deploy | Workflow de build atualizado na main; fonte Flutter permanece em branch isolada; APK e feed real pendentes; nenhuma credencial/dado/visibilidade alterados |


## 01/12/2026 — site público externo

Definido `radar-promo-blog` como interface para visitantes e preservado `radar-promo-brasil` como sistema administrativo. Integração GET somente leitura com o feed Supabase v3, cache/backoff e preservação de links/SubIDs testados no repositório do site. Ver [registro e pendências](./SITE-PUBLICO-2026-12-01.md). Sem mudança de código, tabelas, credenciais, filas ou cron do sistema principal. Hatchable v674 mantida; documentação espelhada como rascunho privado, sem deploy. Fonte de verdade do site: repositório radar-promo-blog. Fonte do feed: Edge Function Supabase existente. Rollback documental: reverter o commit desta entrada.


## 01/12/2026 — auditoria completa do site externo

Revisadas 25 áreas de radar-promo-blog. Corrigidos OAuth, posse de inscrições push, durabilidade VAPID, privacidade de logs/cache, concorrência da busca, catálogo global, formulários, acessibilidade e dependências. Site: 20 testes de código/API, 18 testes Chromium, cinco testes Firestore no emulador; npm audit sem vulnerabilidades conhecidas. No sistema principal, apenas documentação foi alterada. Sem migração/segredo/deploy/worker/publicação real. Hatchable v674 mantida; relatório espelhado como rascunho privado; diferenças anteriores dos índices preservadas. Ver [evidências e limites de homologação](./AUDITORIA-SITE-2026-12-01.md). Baselines e recuperação estão no relatório; commit desta mudança identificável no histórico GitHub.


## 02/12/2026 — continuidade do site e candidato de feed

Corrigida conversão de centavos para reais na fronteira do site, preservado contrato legado e preparado filtro multiloja global. Adicionadas páginas de contato/privacidade condicionadas aos dados reais do responsável e check:launch. Candidato Supabase v4 e snapshot integral v3 versionados; implantação rejeitada pela revisão automática por falta de autorização explícita para substituir endpoint de produção. Feed efetivo v3; Hatchable v674. Consulta read-only Lomadee confirmou uma amostra, sem gravar preços ou disparar publicações. Lockfile principal atualizou ws 8.21.3 para 8.23.1 após aviso de segurança. Testes: site 27+21; principal 261+3; npm audit sem vulnerabilidades nos dois checkouts. Ver CONTINUIDADE-SITE-2026-12-02.md para arquivos, testes, riscos, recuperação e pendências.


## 25/12/2026 — teto de gasto/uso de IA paga (regra R$ 0)

Motivo: auditoria 360 apontou IA sem teto de gasto (`cost_usd` nulo, nenhum cap diário), contra a regra R$ 0 do proprietário.

Comportamento novo: toda chamada paga/externa de IA exige reserva prévia em `lib/ai-budget.js`/`lib/ai-budget-core.js`. Configuração existente (`config.get`, `hatchable.toml`, `.env.example`): `radar_ai_daily_paid_call_cap` com padrão `0` = nenhuma chamada paga; só libera com teto maior que zero definido explicitamente pelo proprietário. `radar_ai_daily_token_cap` (padrão `0` = sem teto de tokens) adiciona teto diário de tokens estimados de texto. O teto é em chamadas/tokens, não em R$, porque o ledger não registra custo monetário por chamada. Contador persistente diário (America/Sao_Paulo) na migration aditiva e idempotente `070_ai_budget_cap.sql` (`radar_ai_budget_usage`: calls, reserved_tokens, blocked_calls; sem prompt/segredo). Reserva atômica antes da chamada, contando a tentativa; contador indisponível falha fechado (`AI_BUDGET_UNAVAILABLE`). Bloqueio retorna erro claro `AI_BUDGET_BLOCKED` (HTTP 429) e é registrado em log sem prompt/segredo e, no Gemini, no ledger `radar_gemini_usage` com status `BUDGET_BLOCKED`.

Caminhos cobertos: Gemini texto/visão/ferramentas (`lib/gemini.js`, por etapa), IA da plataforma texto/imagem (`api/ai/studio.js`, `api/ai/video-ia.js`, `api/ai/image.js`), Runway e Gemini vídeo em POST de geração (`lib/direct-connectors.js`; GET de status de job já criado não passa pelo teto), TTS OpenAI (`api/video-studio/voice.js`). Fora do teto: Ollama local (provedor `ollama`), testes de chave por listagem de modelos e leitura de uso. Fallbacks determinísticos preservados: classificação/copy/social usam texto local, imagem cai no cartão branded, roteiro de vídeo cai no template local, enriquecimento pausa o lote sem marcar a oferta como falha; rotas consultivas retornam o erro claro sem alterar ofertas.

Arquivos: `lib/ai-budget-core.js`, `lib/ai-budget.js`, `lib/gemini.js`, `lib/direct-connectors.js`, `api/ai/{assistant,image,intelligence,media,studio,video-ia}.js`, `api/radar/curator-ai.js`, `api/video-studio/{script,voice}.js`, `api/jobs/ai-enrichment.js`, `hatchable.toml`, `.env.example`, `migrations/070_ai_budget_cap.sql`, `tests/ai-budget.test.mjs`.

Testes: `tests/ai-budget.test.mjs` 9/9 (padrão bloqueia, teto permite até o limite e corta, teto de tokens, falha fechada, fallback, contratos de cobertura/config/migration). `node scripts/check-source.mjs` ok. Suíte completa local sem `node_modules`: 175 pass / 11 fail de arquivo por pacote `hatchable` ausente no ambiente (baseline conhecido 159/170 com dependências; nenhum fail novo atribuível a esta mudança). Nenhuma chamada paga real foi feita em teste.

Riscos/pendências: aplicar a migration 070 no deploy (coordenador integra GitHub↔Hatchable; sem a tabela, teto maior que zero falha fechado e o padrão 0 continua bloqueando). Com o padrão 0, recursos de IA paga ficam indisponíveis até o proprietário liberar um teto — comportamento intencional da regra R$ 0. Rollback: reverter os arquivos acima; a tabela `radar_ai_budget_usage` pode permanecer (aditiva, só contadores).

## 25/12/2026 — Fase 1 segura, frente D: trava de auto-aprovação

Motivo: o gate de entrega da frente A exige oferta `APPROVED`/`PUBLISHED` (aprovação humana) + preço oficial ≤24h, mas quatro caminhos automáticos marcavam `APPROVED` sem humano, esvaziando o gate. Decisão do Emerson: nesta fase nenhum caminho automático produz `APPROVED`; só o PUT autenticado em `api/data.js` aprova.

Arquivos: `lib/ingestion.js` (trava dura: `account_settings.auto_approve` ignorado mesmo se ligado no banco — padrão já era `false` nas migrations 006/008 — oferta ingerida sempre nasce `PENDING`), `api/jobs/shopee.js` (oferta nasce `PENDING`; `validation_status='VALIDATED'` mantido como validação técnica da API oficial), `api/jobs/aliexpress-review.js` e `api/jobs/extension-autopublish.js` (validam tecnicamente sem aprovar: seguem `PENDING` com marcador `AUTO_VALIDATED_AWAITING_HUMAN_APPROVAL` em `classification_reason`, excluído da seleção para não reprocessar a cada ciclo; `approved` no retorno fica 0 e surgem `validated`/`awaitingHumanApproval`). Ingestão não quebra: oferta continua entrando e visível para revisão humana; enfileiramento para revisão (autopilot) preservado, entrega segue barrada pelo gate até aprovação humana. Sem migração, sem apagar dados, sem publicar, sem religar cron. Reversão só em fase futura, com decisão do Emerson (comentários "Fase 1" nos quatro arquivos).

Testes: novo `tests/no-auto-approval-fase1.test.mjs` (6/6) cobrindo os quatro caminhos + varredura de escritores de `APPROVED` em `lib/`/`api/` + aprovação humana preservada; `tests/automation.test.mjs` atualizado para o novo contrato AliExpress. `npm run build` ok (221 arquivos). Suíte completa no clone sem `node_modules`: 190/201, mesmos 11 arquivos que não carregam por falta do pacote `hatchable`/PGlite (pré-existente; baseline da sessão 175/186 com os mesmos 11). Sem commit/deploy nesta frente — coordenador integra GitHub↔Hatchable. Rollback: reverter os quatro arquivos + testes.

## 25/12/2026 — Fase 1 segura, frente A + integração: trava master_v1 e social

Motivação: auditoria 360° apontou publicação sem aprovação humana e sem preço oficial ≤24h pelo caminho `master_v1`. Arquivos: `lib/delivery.js` (gate central: todas as políticas exigem oferta `APPROVED`/`PUBLISHED` + `offer_price_history` `OFFICIAL_API` verificado ≤24h batendo com preço atual; snapshot diário nunca satisfaz; relaxações não comerciais do master_v1 preservadas), `lib/autopilot.js` (enfileirar não marca mais oferta como `READY`), `api/jobs/telegram.js` (promoção legacy→master_v1 só de oferta aprovada, sem tocar status), `lib/social-autopilot.js` (seleção e claim social com os mesmos dois gates). Testes novos: `tests/delivery-master-v1-gate.test.mjs`, `tests/social-autopilot-gate-fase1.test.mjs`; `tests/master-offer-flow.test.mjs` atualizado. Sem publicar, sem enviar mensagem, sem religar cron. Ofertas legadas em status `READY` ficam inelegíveis até reaprovação humana — decisão de triagem pendente.

## 25/12/2026 — Fase 1 sincronização: compatibilidade do runtime Hatchable

Motivo: na aplicação dos arquivos da Fase 1 no Hatchable, a escrita de `lib/ai-budget.js` foi rejeitada pelo transform do runtime (isolated-vm): sintaxe de re-export `export {...} from './ai-budget-core.js'` gera erro de sintaxe. Correção equivalente sem mudança de comportamento: importar os símbolos de `ai-budget-core.js` e exportá-los localmente. Arquivo afetado: `lib/ai-budget.js` (+ esta entrada em `docs/` e espelho `lib/documentation/`). Push GitHub da Fase 1 concluído em 25/12/2026 (commit remoto registrado no relatório de fases); deploy Hatchable na mesma tarefa. Rollback: reverter este commit.

## 25/12/2026 — Fase 1 sincronização: contador de IA sem tabela nova

Motivo: o deploy Hatchable da Fase 1 foi recusado porque a migration 070 criaria a 69ª tabela e o plano Free limita 50 tabelas/projeto (projeto já tem 68). Correção sem apagar nada e sem gasto: o contador do teto de IA reaproveita o ledger existente `radar_gemini_usage` (`purpose` AI_BUDGET_RESERVE/AI_BUDGET_BLOCKED, reserva serializada com `pg_advisory_xact_lock`, dia em America/Sao_Paulo); a migration 070 passou a criar só o índice `idx_radar_gemini_usage_ai_budget`. Comportamento do teto inalterado (padrão 0 bloqueia, falha fechado). Arquivos: `lib/ai-budget-core.js`, `migrations/070_ai_budget_cap.sql`, `tests/ai-budget.test.mjs` (+ esta entrada em `docs/` e espelho `lib/documentation/`). Pendência estrutural registrada: 68 tabelas acima do limite Free de 50 — consolidar tabelas é fase futura com autorização, nada foi apagado. Rollback: reverter este commit (índice pode permanecer).

## 26/12/2026 — Modelo automático de seleção/envio (revoga trava humana da Fase 1) + Fase E canais

Decisão de Emerson (2026-12-26): envio automático, sem avaliação/aprovação humana; avaliação só na saída da API pelo ranking composto existente (mais vendidos, desconto, rating, comissão, histórico, loja oficial). A trava de aprovação humana da Fase 1 (25/12) fica revogada; humano vira override (PUT em `api/data.js` continua, rejeição manual respeitada). Detalhe completo em `docs/MODELO-AUTOMATICO-SELECAO-2026-12-26.md` (+ espelho `lib/documentation/`).

Comportamento novo: `lib/publication-priority.js` passa a decidir a entrada na fila em `lib/autopilot.js` (antes só a saída no Telegram); aprovação automática (`lib/auto-selection.js`, marcador `AUTO_APPROVED_RANKING_V1`) somente até encher o freio existente (56/destino, 672 total); quem não cabe fica `PENDING` reranqueando e expira em 48h; sem preço oficial `OFFICIAL_API` ≤24h batendo com o preço atual não enfileira; `ARCHIVED` revalidada volta pelo ranking; diversidade suave por fonte/categoria no freio; teto IA R$ 0 mantido; gate de entrega (`APPROVED`/`PUBLISHED` + oficial ≤24h) intacto. Gates removidos: desconto <10% no review AliExpress, marcadores `AWAITING_HUMAN_APPROVAL`, defaults score 85/desconto 15% (autopilot/README), social `min_score=70`/`require_approval` padrão, `validation_status='VALIDATED'` só-AliExpress no autopilot, categoria obrigatória para aprovar `REVIEW`. Sem teto diário comercial novo (pendência de Emerson, registrado no doc). Fase E sem envio: Telegram erro permanente de destino → `FAILED` sem degradar o bot, teto de 5 tentativas, truncamento HTML seguro; WhatsApp segue sem destino válido (bloqueio registrado, depende de Emerson). Coleta/publicação NÃO religadas; crons só snapshot + expiração 48h. Sem migração, sem publicar/enviar/gastar. Rollback: reverter o commit nos dois ambientes conferindo hashes.

## 26/12/2026 — RLS deny-by-default aplicado no Supabase

Autorização de Emerson (2026-12-26): "Aplica o RLS e compara os bancos". Projeto Supabase `runnmpzkomcdawwzuift` (Radar Promo Brasil, sa-east-1, Free) reativado no mesmo dia e SQL de `supabase/migrations/20261225120000_rls_deny_by_default.sql` executado manualmente no SQL editor do painel, com sucesso. Auditoria prévia confirmou que feed público (`radar-offers-feed`) e bridge (`radar-db-bridge`) conectam direto no Postgres via `SUPABASE_DB_URL` server-side (dono/BYPASSRLS, sem FORCE RLS), sem chave anon nem Data API; deny-by-default não quebra leitura/escrita legítimas e nenhuma policy pública foi criada.

Evidências medidas após a execução: RLS ligado em 68/68 tabelas `public`; 0 tabelas `public`/`private` sem RLS; 0 policies; grants de `anon`/`authenticated` restantes só nos schemas internos `realtime` (8) e `storage` (32), nenhum em `public`/`private`. Contagens Supabase na mesma sessão: offers 11.689, publications 16.640, offer_price_history 11.734, categories 22, accounts 2; offers max updated_at 2026-12-03. Comparação com o Hatchable: paridade em offers (11.689 x 11.689) e publications (16.640 x 16.640); Hatchable segue mais atual em atividade (offers max updated_at 2026-12-26) e histórico de preços (14.236 x 11.734). Schema Supabase sem 6 tabelas existentes no Hatchable (`media_generation_jobs`, `meli_notification_dispatch_state`, `meli_notification_events`, `message_templates`, `messaging_compliance_events`, `monitors`).

Sem flag de banco ligada, sem migração de dados, sem religar coleta/publicação, sem publicar/enviar, gasto R$ 0. Corte para Supabase continua decisão futura de Emerson (ver `docs/BANCO-SUPABASE-CORTE-2026-12-26.md`). Rollback do RLS, se um dia necessário: desabilitar RLS tabela a tabela e restaurar grants — não recomendado; deny-by-default é a segunda linha de defesa.

## 26/12/2026 — Fase G: rota pública app-feed (correção do 404)

Causa: `GET /api/public/app-feed` retornava 404 `Function not found` no Hatchable v693 porque a rota existia só no commit local `68a8caf` da Fase G sobre base antiga (`9683f54`); nunca entrou na main atual (`90625c3`) nem no deploy. Correção autorizada por Emerson em 2026-12-26 (processar o repo clonado e sincronizar GitHub ↔ Hatchable após aviso de risco; EC2/subdomínio/APK são frentes separadas).

Arquivos: `api/public/app-feed.js` (novo; `GET` público somente leitura, rate-limit 120/min da Fase F, sem segredo no cliente), `lib/public-offers-feed.js` (novo; elegibilidade da vitrine — `APPROVED`/`PUBLISHED` + preço oficial `OFFICIAL_API` ≤24h batendo com o armazenado — paginação/busca/categoria/lojas/ordenação parametrizados, `catalog=1`, centavos `BRL_CENTS`, `contractVersion=5`, catálogo vazio honesto `status: empty`/`total: 0`/`offers: []`, mensagem no modelo automático), `tests/public-app-feed.test.mjs` (novo), `docs/FASE-G-APP-FEED-2026-12-26.md` + espelho `lib/documentation/`, entradas em `INDICE.md` e neste controle (dois lados). Feed com token `/api/public/offers-feed` inalterado. Sem migração, sem dado alterado, coleta/publicação seguem desligadas, nenhuma oferta publicada/enviada, gasto R$ 0. Rollback: remover `api/public/app-feed.js` nos dois lados e redeployar.

## 26/12/2026 — Menu por destinos + telas Site/App somente leitura (Fases 1-2)

Autorização de Emerson (2026-12-26) para as fases 1-2 da auditoria do menu/painel, incluindo sincronizar GitHub ↔ Hatchable após aviso de risco. Menu principal reorganizado em Operação (Central, Radar, Ofertas, Publicações) / Destinos (Telegram, WhatsApp recolhido, Site, App) / Análise (Relatórios) / Gestão (Configurações). Legado (Modo clone, Criação rápida, Curador, Estúdio de IA, Tráfego, Agente Social, Assistente, Leads, Conta/vitrine antiga) fora do menu principal no grupo oculto `archive`, acessível só por hash direto (`#archive`/hash antigo), sem apagar código nem quebrar rotas/views; `#channels`→Telegram, `#groups`→Canais do Telegram. Modelos de mensagem e Escalonador foram para Publicações; bots/conexões para os destinos Telegram/WhatsApp.

Telas Site/App somente leitura via rota nova `GET /api/admin/destinations-health` (`access='member'`, rate-limit 30/min, sem segredo, sem `node:https`/`node:dns`) + `lib/destinations-health.js`: saúde HTTP ao vivo de https://radar-promo.duckdns.org e /app, TLS válido no momento da checagem (validade do certificado sem fonte ainda), commit EC2 conhecido `f8949f8` e versão do app `0.5.0+8` como constantes documentadas sem fonte automática, APK "Em breve — sem keystore", total do feed com a mesma elegibilidade do app-feed; visitas/cliques/usuários/push/downloads = "sem fonte ainda". Fases 3-5 não feitas (sem clique rastreado, sem migração SITE/APP, sem usuários/push). Arquivos: `public/radar.js`, `pages/index.js` (cache-bust), `api/admin/destinations-health.js`, `lib/destinations-health.js`, `tests/menu-destinos-site-app.test.mjs`, `design-system/radar-promo-brasil/MASTER.md`, `docs/MENU-DESTINOS-SITE-APP-2026-12-26.md` + espelho e índices/controle dos dois lados. Sem migração/cron novo, coleta/publicação seguem desligadas, nada enviado/publicado/gasto. Rollback: reverter o commit nos dois ambientes conferindo hashes.

## 26/12/2026 — Menu: canais de mensagem separados de Site e App

Pedido de Emerson (2026-12-26): "Separe canais de WhatsApp e Telegram de Site e app no menu". O grupo único "Destinos" do commit local anterior foi dividido em "Canais de mensagem" (Telegram; WhatsApp recolhido) e "Site e App" (Site; App), fora do grupo de canais. Demais grupos Operação/Análise/Gestão inalterados; legado segue arquivado sem apagar código; rotas e aliases de hash preservados. Arquivos: `public/radar.js`, `pages/index.js` (cache-bust), `tests/menu-destinos-site-app.test.mjs`, `design-system/radar-promo-brasil/MASTER.md`, `docs/MENU-DESTINOS-SITE-APP-2026-12-26.md` + espelho `lib/documentation/` e índice do espelho. Commit local sobre o anterior, sem push/deploy nesta etapa: sincronização GitHub ↔ Hatchable aguarda aprovação de Emerson no cartão. Coleta/publicação seguem desligadas, nada enviado/publicado/gasto. Rollback: reverter este commit local.

## 26/12/2026 — Bloqueios antes de religar, Frente A: piloto Telegram, WhatsApp, Shopee

Autorização de Emerson (2026-12-26): "Corrige os bloqueios antes de religar". Base local `cad7767` (= produção `cfc8864`/Hatchable v695). Somente código local + testes + commit local nesta frente: sem push, sem deploy Hatchable, coleta/publicação seguem desligadas (crons ativos só snapshot de preços e expiração 48h), nenhum envio real, gasto R$ 0, modelo automático/preço oficial ≤24h/expiração 48h intactos. Detalhe em `docs/BLOQUEIOS-FRENTE-A-2026-12-26.md` (+ espelho `lib/documentation/`).

Comportamento novo: (1) modo piloto seguro por padrão (`lib/pilot-core.js`/`lib/pilot.js`, config `radar_pilot_*`): religar o autopilot não arma o Telegram em ~1s com `next_turn_at` vencido — espaçamento mínimo de armamento (padrão 15 min), teto por turno (padrão 2) e por destino/dia (padrão 2, America/Sao_Paulo), espaçamento entre mensagens (padrão 10s); `dry-run` é prévia real sem enfileirar/armar/claim/enviar; `live` só com opt-in explícito. Teste de entrega Telegram ponta a ponta preparado e nomeado (`tests/telegram-entrega-ponta-a-ponta.test.mjs`), pulado por padrão, sem envio executado. (4) WhatsApp GROUP × CHANNEL alinhados (`lib/whatsapp-destination-core.js`): produtor só enfileira destino entregável agora (GROUP com conexão verificada ≤24h; CHANNEL com `radar_whatsapp_channel_enabled=true` + API configurada; COMMUNITY sem entregador) — sem destino válido, WhatsApp fora da fila e sem ocupar o freio; mesma regra em publicação manual/recorrência; cron do canal só como template comentado. (5) Shopee com teto configurável por rodada (`radar_shopee_max_per_round`, padrão 10; excedente adiado em DISCOVERED, sem descarte) e fingerprint estável entre dias com revalidação do preço oficial na oferta existente, sem oferta nova e sem tocar REJECTED.

Arquivos: novos `lib/pilot-core.js`, `lib/pilot.js`, `lib/whatsapp-destination-core.js`, `lib/shopee-import-core.js`, `tests/bloqueios-frente-a.test.mjs`, `tests/telegram-entrega-ponta-a-ponta.test.mjs`; alterados `lib/autopilot.js`, `lib/automation.js`, `lib/recurrences.js`, `api/jobs/{telegram,whatsapp-channel,shopee}.js`, `api/integrations/shopee.js`, `api/data.js`, `hatchable.toml`, `.env.example`, `tests/automation.test.mjs`, índices/controle dos dois lados. Sem migração/tabela nova. Rollback: reverter o commit local; configurações novas têm padrões seguros e podem permanecer.
## 26/12/2026 — Frente B: backup restaurável v3 + limites gratuitos (local, sem ativar)

Autorização de Emerson: "Corrige os bloqueios antes de religar" (auditoria do portal 2026-12-26, riscos 2/3/10). Medido em produção só com SELECT: 68 tabelas, 364.818 linhas, 424,1 MiB; descoberta = 316 mil linhas/~79% (items 100.444/259,5 MiB, snapshots 215.539/76,6 MiB); teto de tabelas do Free (50) já estourado; teto de storage não exposto pela plataforma. Correções: verificador aceita v1/v2/v3 restaurando em PGlite isolado (causa do baseline era v2 gerado × v1 exigido — falha baseline do backup zerada e removida de known-failures); export paginado keyset sem teto de 10 mil linhas/tabela; backup v3 em partes retomável com manifesto/checkpoint/sha256 das partes; job `api/jobs/backup-daily.js` preparado com cron COMENTADO em hatchable.toml (não ativado); retenção de backups 14 diários + 4 semanais em preview; `lib/data-limits.js` com quota (alertas 70%/85%, teto de tabelas) no readiness e retenção de descoberta/arquivados só em preview/dry-run. Arquivos: `lib/backups.js`, `lib/data-limits.js`, `api/backups.js`, `api/jobs/backup-daily.js`, `api/readiness.js`, `scripts/verify-backup.mjs`, `hatchable.toml`, `tests/backup-limits.test.mjs`, `tests/operations.test.mjs`, `tests/known-failures.json`, `docs/BACKUP-E-LIMITES-2026-12-26.md` + espelho e índices. Sem push/deploy/cron ativo, sem apagar dado, sem religar coleta/publicação, gasto R$ 0. Falta ativar: sincronizar GitHub ↔ Hatchable, descomentar cron, primeiro backup real + restore conferido + segunda cópia externa, preencher `radar_db_storage_limit_mb`, decidir 68×50 tabelas e expurgo. Rollback: reverter o commit local.

## 26/12/2026 — Frente D: migrador Supabase ampliado para 68 tabelas + pacote de corte (local)

Base local `ba9a0b1` (Frente A, roteamento completo). Somente código local + testes + commit local: sem push/deploy, nenhum banco alterado, coleta/publicação seguem desligadas, gasto R$ 0. `lib/supabase-migration.js`/`api/admin/supabase-migration.js`: allowlist de 17 → 68 tabelas em ordem segura de FK (`dependsOn` + `validateMigrationConfig`), PK/checkpoint por tabela (sem PK futura só com `uniqueKey`, senão falha fechado), `offers.sub_id` incluída, 6 sequences BIGSERIAL nomeadas com ação confirmada `sequences` (setval = MAX(id)), dry-run somente leitura (schema/contagens/checksums dos dois lados, checkpoint/remaining, estado das sequences) e run ids novos `supabase-corte-20261226-pass1/pass2`. DDL das 6 tabelas faltantes revisado e commitado (`supabase/migrations/20261226_corte_6_tabelas.sql`, FK `offers→monitors` NOT VALID até a cópia, provado em PGlite) — execução é no painel Supabase, a bridge não faz DDL. Detalhe e pacote de corte em `docs/BANCO-SUPABASE-CORTE-2026-12-26.md` (Frente D) + espelho `lib/documentation/` (espelho ressincronizado, faltava a seção da Frente A). Alerta registrado: fonte ~445MB × cota Free 500MB; migrador não apaga nada, expurgo é decisão separada de Emerson. Rollback: reverter o commit local.

## 26/12/2026 — Frente F: checksum da migração sem set_config + sub_id fora da allowlist

Base GitHub main `475f531`/Hatchable v700, flags desligadas, banco ativo Hatchable, nada copiado/expurgado/publicado/enviado, gasto R$ 0. Causa: gateway do Hatchable bloqueia `set_config`, então todos os checksums da fonte falharam no dry-run da Frente E. Correção em `lib/supabase-migration.js` + `api/admin/supabase-migration.js`: checksum normaliza cada coluna para texto pelo tipo real (`udt_name` dos dois lados) — `timestamptz` em UTC explícito via `AT TIME ZONE 'UTC'` + `to_char`, `numeric` com `trim_scale`, `json` canonicalizado, falha fechado sem tipos —, em lotes ordenados pela PK com `COLLATE "C"` nas chaves textuais (items 5.000/lote, snapshots e padrão 20.000), erro de lote reportado com offset sem derrubar o dry-run; `typeMismatches` por tabela no relatório. `offers.sub_id` removida da allowlist (não existe em nenhum banco; offers 40 colunas). Investigação das flags registrada em `docs/BANCO-SUPABASE-CORTE-2026-12-26.md` (Frente F): default `false` no toml, nenhum valor salvo no painel, corte = salvar as três `true` no Configure/Setup do console (sem redeploy, cache de decisão 5s), rollback = salvar falsa(s) no mesmo lugar, limpo só antes da primeira escrita no Supabase. Testes: `tests/supabase-migration.test.mjs` atualizado (sem set_config, timestamptz real em dois fusos, lotes, type drift). Rollback: reverter o commit nos dois ambientes conferindo hashes.

## 26/12/2026 — Migração EC2 fases 2–5: worker construído (instalação pendente de segredos/acesso)

Autorização de Emerson: "Executa as fases 2 a 5". Novos: `workers/ec2-worker.mjs` (runner dry-run padrão, live exige `RADAR_WORKER_OWNER=ec2`), `workers/ec2-jobs.json` (8 jobs, cadência, nomes de env), `deploy/ec2/install.sh` (idempotente, timers desabilitados, env 600 nunca sobrescrito), `tests/ec2-worker.test.mjs`, `docs/MIGRACAO-EC2-WORKER-2026-12-26.md` + espelho/índices. Nenhum cron do Hatchable desligado, coleta/publicação seguem desligadas, gasto R$ 0. Bloqueio exato das fases 2–5 em produção: acesso à EC2 via Instance Connect (navegador) + provisionar segredos do worker (`SUPABASE_DB_BRIDGE_SECRET`, `CONNECTOR_ENCRYPTION_KEY`, `TELEGRAM_BOT_TOKEN_1`) pelo fluxo seguro — valores só existem no cofre do Hatchable. Rollback: reverter commit nos dois ambientes.

## 27/12/2026 — Limpeza de storage (fatia 1) + mídia 48h + backup interno desligado

Autorização de Emerson: apagar fatia 1 do Hatchable e mídia de oferta exclui em 48h sem revalidação. Novos: `lib/media-retention.js`, `api/admin/media-retention-preview.js`, `tests/media-retention-48h.test.mjs`, doc + espelho. Alterados: `api/backups.js` (DELETE escopado), `lib/backups.js` (deleteInternalBackup; job nunca inicia backup novo), `api/jobs/backup-daily.js`, `api/jobs/offer-expiry-48h.js` (mídia preview na rotina), `hatchable.toml` (cron backup-daily removido; config radar_media_retention_apply=false). Mídia só apaga após preview aprovado. Coleta/publicação desligadas, gasto R$ 0. Rollback: reverter commit nos dois ambientes.

## 27/12/2026 — Corte de mídia expirada aprovado + retenção ativa

Autorização de Emerson: "Apaga a mídia expirada de 496 MB". Preview ao vivo idêntico ao aprovado (2.073 objetos, 520.503.766 bytes). Alterado: `hatchable.toml` (`radar_media_retention_apply` default `true`), doc de limpeza + espelho. Rotina horária segue ativa para mídia futura (regra permanente 48h também para mídia); mídia de oferta ativa/fresca e painel preservados; coleta/publicação desligadas. Rollback da rotina: config `false` no Configure ou reverter default nos dois ambientes.

## 27/12/2026 — Auditoria ponta a ponta (botões, quadros, fluxos, cadeia)

Autorização de Emerson: auditar tudo e corrigir o que quebrar. Método: painel real em Chromium local com API simulada fiel às rotas (produção em 429 por teto diário de execução do Hatchable até 21:00 America/Sao_Paulo). 224 botões clicados nas 25 abas, 46 modais, 37 fluxos até o final, mobile 390px e computador. Correções em `public/radar.js`, `public/affiliate-intelligence.js`, `pages/index.js` (cache): regex `data-change` com escape duplo matava selects de período de Relatórios/Consumo de IA (idem conversão numérica e Validation ID); campo oculto obrigatório travava salvar destino; painel de preferências do criador de ofertas inalcançável (`offersWorkspace`). Doc: `docs/AUDITORIA-PONTA-A-PONTA-2026-12-27.md` + espelho. GitHub `0a3aaec`, Hatchable v716. Coleta/publicação desligadas, nada enviado, gasto R$ 0. Rollback: reverter o commit nos dois ambientes.

## 27/12/2026 — Matriz J2–J10 em modo seco + correções seguras
Auditoria J2–J10 sem religar coleta/publicação, sem envio real e sem IA paga; API do painel em 429 até 21:00, evidência simulada rotulada. Correções: confirmação em capturar agora e 3 ações de IA; fronteira 48h00 alinhada ao SQL; retry_after com teto 6h; feed público exige HTTPS/preço positivo e original nulo consistente; WhatsApp manual GROUP exige conexão verificada ≤24h e diagnóstico futuro inválido; manual/lote com lock, guarda de profundidade e idempotência; lote usa ofertas da rota escolhida; aprovação automática órfã em corrida volta a PENDING. Arquivos: `public/radar.js`, `lib/offer-expiry-core.js`, `lib/delivery-retry.js`, `lib/public-offers-feed.js`, `lib/whatsapp-destination-core.js`, `lib/autopilot.js`, `api/data.js`, `api/batches.js`, `tests/auditoria-j2-j10.test.mjs`, `docs/AUDITORIA-J2-J10-2026-12-27.md` + espelho. DISPATCHING velha segue decisão de Emerson. Rollback: reverter commit nos dois ambientes.

## 27/12/2026 — Bloqueadores J2 (cabeça travada/aging), J6 (48h na leitura/rechecagem) e J10 (leitura)

Base clone local `5013952`/Hatchable v718 informado; só edição local + testes, sem commit/push/deploy nesta tarefa, sem religar coleta/publicação, sem envio real, sem IA paga, nenhuma função removida. J2: seletor pagina além do corte de 200 com backfill por destino até teto de varredura de 1.000/ciclo enquanto houver vaga no freio; aging do PENDING (+0,625/h, teto +30) na prioridade efetiva SQL+JS e desempate pela mais antiga; cabeça travada no teto vira `selectionScan.headBlocked` + log. J6: filtro de leitura das 48h (47h59 visível, 48h00 oculta) em seletor, feed público, oportunidades, diagnóstico EVALUATE e catálogo/fila do painel (ARCHIVED/histórico/manual preservados); rechecagem no disparo atrás de `radar_dispatch_recheck_stale` com padrão `off` (modelo atual), `observe`/`block` preparados no entregador Telegram — decisão de Emerson pendente (ligar observe/block, RETRY × cancelar, estender ao WhatsApp). J10 só leitura: contato de incidentes é `account_security_settings.incident_email` (readiness só Boolean, sem expor valor) e segredo do webhook é config `TELEGRAM_WEBHOOK_SECRET` 32–256 validada no servidor sem retornar valor; presença confirmável em `GET /api/readiness`, registro do webhook é passo separado não executado. Arquivos: `lib/auto-selection.js`, `lib/autopilot.js`, `lib/offer-expiry-core.js`, `lib/offer-expiry.js`, `lib/public-offers-feed.js`, `api/radar/opportunities.js`, `api/radar/autopilot.js`, `api/data.js`, `api/jobs/telegram.js`, `tests/bloqueadores-j2-j6-j10.test.mjs`, `tests/modelo-automatico-selecao.test.mjs`, `docs/BLOQUEADORES-J2-J6-J10-2026-12-27.md` + espelho/índices. Rollback: reverter o diff nos dois ambientes conferindo hashes.

## 27/12/2026 — Bloqueadores J4 (vazio honesto sob 429) e J5 (trava manual WhatsApp)

Base clone local `5013952`/Hatchable v718 informado; só edição local + testes, sem commit/push/deploy nesta tarefa, sem religar coleta/publicação, sem envio real, sem IA paga, nenhuma função removida. J4: app-feed/offers-feed/legado Supabase distinguem `empty` (200, total 0) de `unavailable` (503, `FEED_RATE_LIMITED`/`FEED_UNAVAILABLE`, total null, Retry-After 5–3600s); último catálogo bom em memória ≤5 min servido `stale` rotulado com generatedAt; item filtrado na saída logado + `filteredOut`; 429 público ganha status/code; offers-feed alinhado (preço>0, HTTPS, original nulo consistente). Frontend do site é repo separado (`radar-promo-blog`) — contrato documentado p/ ele tratar status sem mostrar 0 ofertas sob falha. J5: config `radar_whatsapp_manual_locked` default `true` (padrão travado, 423 `WHATSAPP_MANUAL_LOCKED`); destravamento explícito `false` ainda exige confirmação, conexão verificada ≤24h/canal pronto e registro `WHATSAPP_MANUAL_ENQUEUE` em activity_log na mesma transação; recorrência WhatsApp sob a mesma trava (ativação e execução); Telegram/automático intactos. Decisão pendente de Emerson: trava dura × destravar geral × destinos permitidos (allowlist exige implementação nova). Arquivos: `lib/public-offers-feed.js`, `api/public/offers-feed.js`, `lib/security.js`, `supabase/functions/radar-offers-feed/handler.js`, `lib/whatsapp-destination-core.js`, `api/data.js`, `lib/recurrences.js`, `public/radar.js`, `hatchable.toml`, `tests/bloqueadores-j4-j5.test.mjs`, `tests/public-app-feed.test.mjs`, `docs/BLOQUEADORES-J4-J5-2026-12-27.md` + espelho/índices. Rollback: reverter o diff nos dois ambientes conferindo hashes.

## 27/12/2026 — Decisão: trava dura WhatsApp manual + DISPATCHING block

Emerson decidiu travar o manual de WhatsApp e bloquear DISPATCHING velho. `isWhatsappManualLocked` sempre true (config nenhuma destrava, 423 sem enfileirar, função visível); `parseDispatchRecheckConfig` sempre block (oficial >24h/48h vencida/nunca revalidada volta a RETRY sem entregar, Telegram e WhatsApp Channel). Arquivos: `lib/whatsapp-destination-core.js`, `lib/offer-expiry-core.js`, `api/jobs/whatsapp-channel.js`, `api/jobs/telegram.js`, `lib/recurrences.js`, `public/radar.js`, `hatchable.toml`, testes bloqueadores, `docs/DECISAO-TRAVA-WHATSAPP-DISPATCHING-2026-12-27.md` + espelho/índices. Sem religar/enviar/IA paga. Rollback: reverter commit nos dois ambientes.

## 27/12/2026 — Pacote Stitch/Emerson: WhatsApp automático + avulso, contenção piloto

Base clone local `723126d`; só edição local + testes, sem commit/push/deploy, sem religar coleta/publicação, sem envio real, sem IA paga, nenhuma função removida. Modelo: WhatsApp automático como Telegram/Site/App, avulso em todos os canais; contenção piloto sem destino válido é porta de etapa, não cadeado permanente (trava dura anterior substituída, config legada inerte). Segurança: `radar_whatsapp_pilot_destination_ids` nova vazia por padrão (IDs internos) + `radar_whatsapp_pilot_open` nova fechada por padrão; fora da lista/fechado, automático e avulso por qualquer entrada não enfileiram/entregam, inclusive destino válido novo e fila preexistente não claimável (ponte grupo e canal). Critérios de abertura: lista + flag de Emerson + destino válido tipo/permissão/conexão verificada + tetos/freio + DISPATCHING block + confirmação/idempotência do avulso. Inventário grupo/canal/comunidade/outros em `docs/PACOTE-STITCH-WHATSAPP-CONTENCAO-PILOTO-2026-12-27.md` (+ espelho). Gaps corrigidos: bypass PUT publication, recusa em activity_log, textos da tela, share nativo sem instrução WhatsApp fora da contenção, DISPATCHING grupo recheca, fronteira 24h inclusiva consistente, motivo nunca-revalidada, RETRY terminal CANCELLED sem zumbi, backfill/contadores antes-depois Telegram/canal/ponte, canal hoje fechado/autopilot fechado documentados, case `whatsapp_channel_api_url` corrigido. Rollback: reverter o diff nos dois ambientes conferindo hashes; configs novas com padrões seguros podem permanecer.

## 27/12/2026 — Trio 100%: porta única, mídia, ranking/dedup, CI/PRs
Autorização de Emerson: "100% full trio" (18:49) e "comissão só desempate final no ranking piloto, nunca promove oferta pior" (18:54). Base GitHub `e5feba5`/Hatchable v721. Porta única de política (`lib/policy-gate.js`) para automático, manual avulso, pull WhatsApp GROUP, scheduler/`scheduler.now`, Clone, Criação rápida, recorrência, canal e social: contenção WhatsApp piloto lista vazia, tetos 2/turno e 2/destino/dia conjuntos (dia America/Sao_Paulo), freio 56/672, DISPATCHING block, idempotência e registro em `activity_log`; guarda atômica de tetos no claim. Mídia inválida (`lib/media-policy.js`): validação antes de enfileirar/consumir turno, permanente→FAILED terminal, transitório→RETRY teto 3, fallback texto removido (barrar; conflito com Regra Master §17.5 registrado p/ Emerson confirmar). Cota 429 (`lib/collection-quota.js`): orçamento 60/min/provedor, Retry-After respeitado, cache GET curto, sem religar coleta. Ranking (`lib/publication-priority.js`): ausente=neutro, Choice só selo real, desconto/histórico sem dupla contagem, comissão peso 0 e só último desempate após score+idade, pesos somam 100; dedup canônico entre fontes + atribuição de afiliado (`lib/canonical-dedup.js`), diversidade proporcional ao piloto, evidência por fonte (`lib/ranking-evidence.js`). CI: vermelho determinístico há 41 commits desde 25/12, e5feba5 falhou no test:gate, CodeQL/audit verdes; 56 PRs abertas nenhuma mergeável (recomendação fechar, nada fechado). Coleta/publicação desligadas, nada enviado, sem IA paga, nenhuma função removida. Docs: `docs/PORTA-UNICA-POLITICA-2026-12-27.md`, `docs/RANKING-DEDUP-ATRIBUICAO-2026-12-27.md` + espelhos. Rollback: reverter commit nos dois ambientes conferindo hashes.

## 27/12/2026 — Diagnóstico e correção das 9 regressões do test:gate

Clone local `radar-gate-diag` a partir de `radar-v720-evidence` (HEAD local `723126d` + trio não commitado preservado; `e5feba5` é a base GitHub informada e não existe no histórico local). Sem commit/push/deploy, sem religar coleta/publicação, sem envio real, sem IA paga, nenhuma função removida, nenhuma asserção enfraquecida e nada adicionado a `tests/known-failures.json`. Origem comprovada rodando os 4 arquivos focados em `b0d74eb` (26/12), `5013952`, `723126d` limpo e com o trio: backup já falhava em 26/12; safeUrl quebrou no painel de 27/12 (`8079c90`); AliExpress (regex do paging `d68a347`) e recorrência (trava dura `723126d`) são de 27/12 pré-trio; revezamento/claims/número/pull/destinos foram introduzidos pelo trio (contenção piloto fechada por padrão). Correções: fixture de `tests/operations.test.mjs` abre o piloto só no teste (banco em memória, destinos fictícios, tetos elevados; contenção/tetos cobertos em pacote-stitch/policy-gate) e restaura o ambiente; regex de `tests/automation.test.mjs` aceita `{...options, offset: scanned}` mantendo o isolamento por fonte; `lib/whatsapp-destination-core.js` retorna 412 permanente de tipo sem entregador (COMMUNITY) antes do 423 temporário da contenção; `lib/backups.js` deriva a tabela referenciada de FK composta via `constraint_column_usage` pelo nome da FK (`unique_constraint_name` é NULL p/ índice único e a aresta sumia do topo-sort: schedules antes de promo_groups quebrava a restauração v2/v3); `public/radar.js` usa `esc(safeUrl(url))` no link de login. Resultado: focados 66/69 (só baseline 3), `npm run build` verde (253 arquivos) e `npm run test:gate` verde (456 testes, 452 pass, 3 falhas = baseline conhecido). Rollback: reverter este diff no clone; produção/Hatchable intocados.

## 27/12/2026 — Mídia inválida cai pra texto (decisão de Emerson 22:04)
Autorização de Emerson: "Mídia inválida cai pra texto". Resolve o conflito §17.5 do trio v722. Porta única permite com `POLICY_ALLOWED_MEDIA_TEXT_FALLBACK`; permanente→fallback imediato, transitório→retry mídia teto 3 antes do fallback; texto reconstruído só com campos revalidados da oferta atual, sem herdar texto/link; registro `MEDIA_TEXT_FALLBACK_*`; tetos/freio/contenção inalterados; Instagram sem mídia falha registrado (API exige imagem), Facebook `/feed` texto, Criação rápida imagem opcional. Arquivos: `lib/media-policy.js`, `lib/policy-gate.js`, `lib/autopilot.js`, `lib/social-autopilot.js`, `api/jobs/telegram.js`, `api/jobs/whatsapp-channel.js`, `api/n8n/bridge.js`, `api/batches.js`, `api/data.js`, `api/social/autopilot.js`, testes policy-gate, Regra Master §17.5, `docs/MIDIA-FALLBACK-TEXTO-2026-12-27.md` + espelhos. Coleta/publicação desligadas, nada enviado, sem IA paga. Rollback: reverter commit nos dois ambientes conferindo hashes.

## 27/12/2026 — Ranking: gap Mercado Livre corrigido (ML dentro do piloto)
Decisão de Emerson (22:44): ML dentro, corrigir gap 23 antes do go. Decomposição: rating 9,43 + loja 6,60 + vendas 5,77 + BR 1,20. `lib/publication-priority.js` renormaliza núcleo universal (radar/desconto/histórico/marca) e enriquecimento (rating/vendas/loja/Choice/BR) só sobre conhecidos; ajuste de enriquecimento teto +-2, impulso exige cobertura >=70, piso sem bônus 35, comissão só desempate; SQL espelho exato. Aging PENDING teto +3 (`lib/auto-selection.js`). Shadow run seco por fonte (`lib/ranking-shadow.js`). Sintético equivalente Shopee 62,52 x ML 60,52, gap 2,00. Coleta/publicação desligadas, nada enviado, sem IA paga. Doc: `docs/RANKING-GAP-ML-2026-12-27.md` + espelho. Rollback: reverter commit nos dois ambientes conferindo hashes.

## 27/12/2026 — Ranking: mais vendidas primeiro, sem limiar fixo
Decisão de Emerson (22:53-22:54): limiar 20%/R$20 recusado, "sempre chamar primeiro as mais vendidas"; autorização explícita de processar o código v724. Ordem lexicográfica em todos os caminhos (seletor autopilot, fila/claim, Telegram, WhatsApp Channel, ponte n8n, agendadas, shadow): travas duras (oficial <=24h, 48h, HTTPS, preço>0, tier), vendas conhecidas pelo número real, desconhecidas pelo neutro 99 (nunca zero; ML/Lomadee não enterrados), score renormalizado v724 + aging teto +3, idade, comissão só último desempate. Sem limiar comercial, ninguém rejeitado por venda/desconto. Score/gap inalterados: Shopee 62,52 x ML 60,52 = 2,00. Arquivos: `lib/publication-priority.js`, `lib/queue-core.js`, `lib/autopilot.js`, `lib/ranking-shadow.js`, `api/jobs/telegram.js`, `api/jobs/whatsapp-channel.js`, `api/n8n/bridge.js`, `api/jobs/hourly.js`, `tests/ranking-dedup-atribuicao.test.mjs`, `docs/RANKING-MAIS-VENDIDAS-PRIMEIRO-2026-12-27.md` + espelho/índices. Coleta/publicação desligadas, nada enviado, sem IA paga. Rollback: reverter commit nos dois ambientes conferindo hashes.

## 27/12/2026 — Painel: faixa de saúde, selo seco/real, impacto, busca global

Emerson autorizou incluir ideias úteis em todas as funcionalidades. Faixa de saúde nas 25 abas, selo SECO/REAL, confirmação com impacto no todo e busca global que só navega. Nenhuma função removida, nada religado/enviado. Doc: `docs/PAINEL-SAUDE-SELO-BUSCA-2026-12-27.md` + espelho. Rollback: reverter commit nos dois ambientes.

- 2026-12-28 — Lane manual ML (Emerson “Faça”): importar meli.la do Gerador oficial + preço manual MANUAL_AFFILIATE_PAGE válido 48h, sem virar OFFICIAL_API, sem scraping/cookie, importar não enfileira/publica, porta única/tetos/freio/contenção/DISPATCHING valendo. Doc: LANE-MANUAL-ML-2026-12-28.md. Coleta/publicação não religadas.

- 2026-12-28 — CI gate/e2e corrigidos (Emerson "Sim" processar clone): 3 contratos de teste atualizados ao SQL compartilhado de preço confiável sem enfraquecer asserção (queue-scheduler, pacote-stitch fronteira 24h/48h, bloqueadores-j4 offers-feed; oficial 24h/manual 48h, snapshot fora); e2e causa era contraste da pill SECO/idle 4,23<4,5 na faixa de saúde, cor #475569 em public/radar-panel-v6.css. Build 260 OK, gate 479 testes 475 pass/3 baseline/1 skipped (sem regressão nova), e2e 3/3. Coleta/publicação não religadas, nada enviado. Rollback: reverter commit/deploy nos dois ambientes.

- 2026-12-28 — Reconciliação de documentação (decisões do Pikachu):
  arquivos divergentes entre docs/ e lib/documentation/ igualados
  (lib como fonte nas cópias byte a byte, fusão em INDICE e SITE-PUBLICO,
  newline final em 4); índice único com seção de superados/revogados e
  faixa de superado no topo dos 7 documentos revogados, nos dois caminhos;
  backup de crons de 03/12 fora de public/ e preservado só como registro
  histórico neutralizado em lib/documentation/ (não restaurar); estado
  registrado: Hatchable v731 live, coleta/publicação desligadas, piloto
  Telegram NO-GO, lista curta P0 em ESTADO-PILOTO-2026-12-28.md; adendo
  normativo novo na Regra Master fora deste lote. Nada religado, nada
  enviado. Rollback: reverter o commit nos dois ambientes conferindo hashes.

- 2026-12-29 — Preview de manutenção somente leitura / bloat (Emerson
  "Faça tudo", frente 2): rota nova `GET /api/admin/maintenance-preview`
  (admin) + `lib/maintenance-preview.js`/`lib/maintenance-preview-core.js`
  vigiando bytes/linhas por tabela (count exato nas 5 alvo: items,
  snapshots, offers, publications, offer_price_history), espaço morto
  estimado com método nomeado (EMPTY_TABLE_BYTES /
  PG_STAT_DEAD_TUPLE_RATIO, fallback SEM_PG_STAT nomeado) e candidatas a
  compactação com ganho em faixa. Sem DDL/VACUUM/TRUNCATE, sem flag de
  apply, sem Edge Function/segredo; compactar é decisão separada.
  Motivação: readiness v734 WARNING 385.892.352/524.288.000 bytes
  (73,6%), snapshots 40.034.304 B com 0 linhas. Doc:
  BACKUP-E-LIMITES-2026-12-26.md (espelhos docs/ e lib/documentation/
  re-igualados). Coleta/publicação não religadas, nada enviado/apagado.
  Rollback: reverter commit/deploy nos dois ambientes conferindo hashes.
