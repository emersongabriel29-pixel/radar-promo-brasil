# Radar Promo Brasil — livro-razão de auditorias

> Registro cronológico e append-only. Não apagar nem reescrever entradas anteriores. Corrigir informações por novo adendo datado, com referência à entrada original e evidência que motivou a correção.

## Como utilizar

1. Criar uma entrada por auditoria ou etapa de auditoria.
2. Registrar o escopo e o estado real observado antes de começar.
3. Distinguir **VERIFICADO**, **HISTÓRICO**, **INFERÊNCIA**, **NÃO VERIFICADO**, **BLOQUEADO** e **FALHOU**.
4. Registrar fontes, caminhos, commits, versões, horários e resultados.
5. Não marcar como concluído o que não foi executado e comprovado.
6. Não misturar resultados de ambientes diferentes.
7. Não incluir tokens, senhas, cookies, chaves privadas ou dados pessoais.
8. Registrar também auditorias sem alterações e explicar por que nenhuma alteração foi necessária.
9. Ao retomar uma auditoria, consultar a última entrada e continuar da próxima etapa não concluída.
10. Ao encontrar evidência que contradiga uma conclusão anterior, criar adendo; não apagar o histórico.

## Modelo de entrada

Copie este modelo para cada nova auditoria:

### AUD-[AAAA-MM-DD]-[identificador] — [título]

- **Data/hora e fuso:**
- **Responsável/agente:**
- **Status:** NÃO INICIADA | EM ANDAMENTO | CONCLUÍDA | PARCIALMENTE CONCLUÍDA | BLOQUEADA
- **Objetivo:**
- **Escopo incluído:**
- **Escopo excluído:**
- **Restrições/autorização aplicável:**
- **Estado inicial GitHub:** branch, commit e fontes.
- **Estado inicial Hatchable:** projeto, versão, deployment e fontes.
- **Estado inicial de dados/filas:** consultas, horário e limitações.
- **Etapas executadas:**
- **Etapas não executadas:**
- **Evidências:** caminhos, hashes, logs, IDs, resultados e horários.
- **Fatos verificados:**
- **Fatos históricos ainda não reconfirmados:**
- **Inferências/hipóteses:**
- **Itens não verificados/bloqueados:**
- **Problemas encontrados:**
- **Causa raiz confirmada ou ainda hipotética:**
- **Arquivos analisados:**
- **Arquivos alterados:**
- **Impacto e efeitos colaterais previstos:**
- **Efeitos colaterais observados:**
- **Testes executados e resultados:**
- **Funcionalidades preservadas/regressões verificadas:**
- **Commit resultante:**
- **Versão/deploy resultante:**
- **Divergências GitHub ↔ Hatchable:**
- **Riscos e pendências:**
- **Próxima etapa exata:**
- **Referências a entradas anteriores:**

---

## Registro inicial — criação da estrutura de continuidade

### AUD-2026-11-07-DOCS — Criação dos documentos de contexto e rastreabilidade

- **Data:** 07/11/2026.
- **Status:** PARCIALMENTE CONCLUÍDA até a confirmação de todos os commits e da leitura posterior dos arquivos.
- **Objetivo:** criar a estrutura documental permanente para preservar contexto, registrar auditorias e controlar impactos de mudanças.
- **Escopo:** criação de `docs/MASTER-CONTEXT.md`, `docs/AUDIT-LEDGER.md` e `docs/CHANGE-IMPACT-LOG.md`.
- **Restrições:** nenhuma alteração de código de aplicação, banco, migrations, integrações, filas, credenciais, agendamentos ou publicação; nenhum deploy.
- **Estado inicial GitHub verificado:** branch `main`; último commit observado antes da criação: `2d34776aaf12ee14f1f639546ab52eaf00dce7e9`.
- **Estado inicial Hatchable verificado:** projeto `proj_1Xj94QxQmCam`; versão live observada 638; deployment indicava 269 arquivos e 129 funções. Inventário de arquivos indicava 270 itens.
- **Arquivos existentes consultados:** `README.md`, `docs/HATCHABLE-GITHUB-SYNC-RULE.md`, `docs/RELEASE.md`, `docs/AUDITORIA-2026-09-30.md`.
- **Verificação de existência:** os três caminhos novos não existiam no GitHub antes da criação. O inventário Hatchable consultado não listou pasta `docs/`.
- **Limitação:** a interface Hatchable disponível nesta sessão documenta escrita somente em `public/`, `api/`, `migrations/` e arquivos específicos de configuração; portanto, não foi usado um caminho alternativo público para simular documentação privada.
- **Impacto previsto:** somente documentação versionada no GitHub; sem impacto esperado no runtime da aplicação.
- **Testes:** nenhum teste npm executado, pois esta etapa é exclusivamente documental e não altera código executável. A validação apropriada é confirmar os três arquivos no branch e reler seu conteúdo.
- **Deploy:** não realizado nem solicitado.
- **Pendências:** confirmar os três commits/arquivos no GitHub, reler o conteúdo gravado e registrar o estado final; Hatchable permanece sem cópia destes documentos.
- **Próxima etapa:** validar os arquivos no GitHub e registrar os SHAs/commits resultantes. Não fazer deploy para distribuir documentação.

## Adendos

Nenhum adendo registrado até o momento.


### Adendo 2026-11-07 — confirmação da criação

- Os três arquivos foram relidos com sucesso no GitHub `main` após a criação.
- Commit de criação de `docs/MASTER-CONTEXT.md`: `9746a283c53f6b2e2a03168cc2e0e8f6bba3345b`.
- Commit de criação de `docs/AUDIT-LEDGER.md`: `f8d12b52f24f4dff625ddf9b79785f217ce831d7`.
- Commit de criação de `docs/CHANGE-IMPACT-LOG.md`: `85e2a4f8fdeea2fcf4ca4e217110fe7ad08375de`.
- Último commit observado após a criação: `85e2a4f8fdeea2fcf4ca4e217110fe7ad08375de`.
- Resultado: criação documental confirmada no GitHub. A pendência de confirmação dos arquivos foi encerrada.
- Hatchable permanece na versão 638; os documentos não foram copiados para lá porque o destino `docs/` não apareceu no inventário e a interface de escrita disponível não aceita esse caminho. Nenhum deploy foi realizado.
- Testes npm não foram executados porque não houve alteração de código executável. Nenhuma afirmação de validação funcional do aplicativo é feita.


### AUD-2026-11-08-CONTINUIDADE — diagnóstico e proposta isolada

- Status: PARCIALMENTE CONCLUÍDA; diagnóstico privado Hatchable BLOQUEADO.
- Autorização: prompt mestre do titular; sem autorização específica para envio real, gastos ou ações destrutivas.
- Baseline: main cf20a088e4fe2ac32f43fbe777b7f49fa7423cbb; fonte da proposta é código GitHub, produção não sobrescrita.
- Branch: codex/audit-medication-enqueue-20261108; sem merge/deploy.
- Fatos: CSS públicos divergem; JS radar é idêntico. API privada 401 sem sessão. GitHub conectado com escrita.
- Histórico de versões/crons em documentos anteriores não foi reconfirmado como estado atual.
- Alteração: gate exclui medicamentos de novos enfileiramentos; preserva registro e acessórios. Não protege sozinho filas preexistentes nem todos os canais.
- Escopo, evidências, 16 frentes, recuperação, complementares, controles, dez fases e pendências: docs/AUDITORIA-CONTINUIDADE-2026-11-08.md.
- Risco médio; causa confirmada por reprodução do gate e teste de enqueue em memória. Rollback por reversão do commit, sem rollback de dados.
- Próxima etapa exata: obter versão/manifesto/arquivos privados Hatchable, reconciliar backend e validar exclusão no dispatcher e demais caminhos antes de merge/deploy.


## Validação final da proposta em branch

- npm run build: aprovado, 205 arquivos JavaScript. O script verifica sintaxe, não produz bundle.
- node --test tests/master-offer-flow.test.mjs tests/medication-enqueue.test.mjs: 10 aprovados, zero falhas; teste de enqueue usa banco em memória e não envia mensagem.
- npm test: 243 testes, 236 aprovados, sete falhas preexistentes mantidas. Não há liberação integral da suíte.
- npm run test:e2e: três aprovados no adapter standalone, scheduler desativado.
- npm audit --audit-level=moderate: nenhuma vulnerabilidade reportada.
- Teste adicional anterior de lib/category-classifier.test.js: nove aprovados; classificador não modificado nesta proposta.
- Nenhuma API externa/canal homologado; nenhum dry-run Hatchable disponível; sem deploy, sem merge e sem alteração de dados de produção.
- Resultado: proposta validada no escopo restrito de novo enqueue via canEnterOfferFlow, não homologada para produção.
- Commit/PR: consultar o commit e a URL do PR que contém este registro; não há versão Hatchable correspondente.


### Adendo de 08/11/2026 — conexão Hatchable e reconciliação da proposta

- Acesso autenticado owner confirmado no projeto Radar Promo Brasil, versão 664 LIVE. O bloqueio anterior de conexão foi resolvido; outros bloqueios continuam individualmente registrados.
- Comparados 267 caminhos comuns GitHub/Hatchable: 190 hashes iguais, 77 diferentes, sem conclusão automática de diferença funcional.
- Conferidos schema com 67 tabelas, crons, logs e contagens agregadas de ofertas/publicações/descoberta, conexões, backups, receipts e vendas.
- Nenhum dado operacional modificado. Não executar worker como teste.
- Proposta de médio risco: espelhar o gate e a documentação do PR #193 no WIP, sem deploy. Fonte de verdade para o gate: PR testado sobre baseline equivalente; demais divergências preservadas.
- Documentação privada em lib/documentation corresponde aos documentos GitHub em docs; não expor em public/.
- Detalhes e limites: AUDITORIA-CONTINUIDADE-2026-11-08.md. Versão publicada continua 664 até prova de novo deployment.


### Resultado do espelhamento no WIP Hatchable

- Gate lib/offer-flow-policy.js e oito documentos privados foram salvos no WIP, preservando os arquivos divergentes fora do escopo. Documentação em docs/ no GitHub corresponde a lib/documentation/ no Hatchable. Testes Node permanecem no repositório, pois não são arquivos executáveis no isolate.
- dry_run_deploy: ok=true, errors=[], warnings=[]; próxima versão calculada 665, 122 funções API, nove páginas e 73 migrations detectadas. Nenhum deploy executado.
- run_code somente computacional: fontes locais do detector/gate enviadas como funções puras ao isolate, sem importação de módulo nem chamada ao dispatcher: Paracetamol 750 mg -> eligible:false/MEDICATION_PUBLICATION_EXCLUDED; porta-comprimidos -> true; produto +18 -> true. HTTP 200, 23 ms. Não é teste de endpoint implantado.
- O código do gate e os documentos foram comparados por SHA-256 com o inventário WIP. Não existe alegação de sincronização integral das plataformas: persistem 77 divergências de hash na baseline, incluindo adapters e migrations, e a produção continua v664.
- A suíte local continua com 236 aprovações e sete falhas preexistentes. O patch não resolve filas preexistentes/dispatchers. Portanto, PR #193 permanece em rascunho, sem merge e sem deploy.
- Próximas ações: revisar diferenças funcionais em arquivos de entrega; validar todos os caminhos de publicação de medicamentos; tratar testes legados e causas de falhas; homologar APIs oficiais e receitas; backup/restauração; só então concluir reconciliação e liberação.


### AUD-2026-11-08-PARECER-35 — consolidação rastreável

- Autorização: titular solicitou auditoria completa dos 35 itens e reiterou atualização documental no GitHub e Hatchable.
- Baseline: main cf20a088e4fe2ac32f43fbe777b7f49fa7423cbb; PR #193 antes da consolidação a16aac9a432257fbe93befb7bce8873ef970f8f3; produção v664.
- Escopo: parecer de cada seção P01–P35, 16 frentes, recuperação de 44 PRs, nove complementares, 22 controles e dez fases.
- Leitura integral dos 77 arquivos divergentes; 47 diferenças de formatação/comentários normalizadas e 30 diferenças restantes de código/conteúdo/configuração. Não reconciliadas em lote.
- Testes novos de leitura: Shopee/Lomadee retornam um produto; AliExpress resp_code405 não tratado; Rakuten falha com token salvo; dois tokens Mercado Livre retornam401; Magalu sem TenantID; diagnóstico Telegram Casa & Lar/Pet passa sem envio.
- Risco/resultado: REPROVADO PARA LIBERAÇÃO; sistema não está 100% homologado. Bloqueios não foram convertidos em aprovações.
- Nenhum código de aplicação alterado nesta consolidação. Nenhum token renovado, dado operacional escrito, mensagem enviada, migration, merge, deploy ou gasto realizado.
- Documentos de domínio atualizados; JSONs de evidência sanitizados versionados e espelhados em lib/documentation no WIP.
- Teste filtrado de backup falhou por dependência de fixture; operations completo:19/20, restore36tabelas passa. CI falha em npm test e pula audit/E2E.
- Próximo passo: tratar F01(envelope AliExpress), F02(testes/CI) e F03(reconciliação por arquivo), com análise de impacto antes de implementação. Filas reais não serão reprocessadas sem plano quantitativo/recuperação.
- Commit final: consultar o commit que contém esta entrada no PR#193; versão publicada continua664. Rollback documental por reversão de commit/conteúdo WIP; sem dados a reverter.

### AUD-2026-11-12-QUEUE-CLASSIFICATION — correção da fila e classificação Lomadee (WIP)

- **Data/hora:** 12/11/2026, 07h13–07h20 BRT.
- **Status:** EM ANDAMENTO; alterações salvas no WIP Hatchable, ainda não implantadas.
- **Autorização:** solicitação explícita do titular: “Resolva”.
- **Baseline Hatchable:** projeto `proj_1Xj94QxQmCam`, deployment live v664; sem deploy nesta etapa.
- **Causa confirmada — relatórios:** `api/reports.js` calculava pendentes como DISCOVERED + FAILED + PROCESSING, omitindo READY_FOR_LINK; `public/radar.js` repetia a fórmula e somava READY_FOR_LINK com LINKED/IMPORTED na métrica de prontos. O agrupamento de erro do backend usava `MAX(last_error)`, que não garante cronologia.
- **Causa confirmada — Lomadee:** `lib/lomadee-catalog.js` priorizava `option.name` sobre `product.name`, permitindo que o nome de uma variação substituísse o nome real do produto na classificação. O classificador compartilhado já tinha regra de medicamentos em `lib/product-safety.js`, mas o caminho da fila Lomadee não a aplicava de ponta a ponta.
- **Arquivos WIP alterados:** `api/reports.js`; `public/radar.js`; `lib/lomadee-catalog.js`; `lib/product-safety.js`; `api/jobs/lomadee-discovery-queue.js`; `api/jobs/lomadee-link-queue.js`; `api/integrations/lomadee.js`.
- **Mudanças:** pendentes agora usam DISCOVERED + PROCESSING + READY_FOR_LINK; painel separa prontos para link de vinculados/importados e mostra pendentes por marketplace; erro recente passa a ser selecionado por `created_at DESC`; descrição do alerta acompanha a fórmula; classificação Lomadee prioriza `product.name`; medicamento é reconhecido pelo helper de segurança e sai do caminho de READY_FOR_LINK, inclusive no worker de link; adicionada detecção de antiácidos ao filtro existente; importação Lomadee usa o mesmo título priorizado.
- **Dados de produção:** nenhuma linha alterada. Não foram executados INSERT/UPDATE/DELETE, workers, chamadas de API externa, publicação, mensagens ou reprocessamento. Nenhuma fila histórica foi reclassificada ou movida.
- **Impacto esperado:** corrige apenas contagem/visualização e novos itens que passarem pelos caminhos Lomadee após o deploy. Não corrige automaticamente os medicamentos ou armários já existentes; estes exigem revisão/backfill separado com plano e autorização.
- **Validação pendente:** dry-run Hatchable, testes puros da classificação (medicamentos, armário de cozinha, variação de nome), conferência dos arquivos GitHub sem sobrescrever divergências, PR e deploy após validação. Não afirmar correção em produção até concluir essas etapas.
- **Riscos/limites:** o limite mensal do banco Hatchable já foi reportado anteriormente; consultas autenticadas/relatórios devem ser revalidados após a liberação de quota. O cron horário existente será mantido; nenhum agendamento foi alterado.


### Adendo 2026-11-12 — implantação observada e conferência de manifesto

- **Status:** DEPLOYMENT HATCHABLE CONFIRMADO — v667 LIVE.
- **Evidência:** get_deployment retornou v667 LIVE, implantado em 12/11/2026 às 10:20:03 UTC. Os hashes do manifesto live coincidem com os hashes WIP dos sete arquivos de código alterados e do lib/documentation/AUDIT-LEDGER.md.
- **Dry-run:** ok=true, errors=[], warnings=[]; manifesto esperado com 124 funções API, 15 arquivos públicos, 9 páginas e 74 migrations (sem nova migration).
- **Runtime:** run_function e run_code retornaram HTTP 429 usage_limit antes da execução. Não foi possível executar os testes funcionais nem reconsultar o endpoint de relatórios; portanto, a validação de runtime permanece BLOQUEADA, apesar da implantação confirmada.
- **GitHub:** branch codex/fix-queue-classification-20261112-v2; PR #197 aberto em rascunho: https://github.com/emersongabriel29-pixel/radar-promo-brasil/pull/197. PR #196, branch anterior divergente, fechado. Nenhum PR foi mesclado.
- **Dados/efeitos:** nenhuma linha operacional alterada, nenhuma fila reprocessada, nenhum worker ou API externa executado, nenhuma mensagem ou publicação enviada. O deploy não incluiu mudança de schema nem migration nova.
- **Limite funcional:** a correção protege os novos itens que passarem pelo fluxo Lomadee após v667. Registros antigos de medicamentos e armários de cozinha desviados não foram corrigidos em lote; continuam exigindo plano de revisão/backfill autorizado.
- **Próxima etapa:** após a quota do banco ser restabelecida, executar testes funcionais sem disparar workers, confirmar o endpoint /api/reports e validar os novos itens em amostra controlada. Revisar PR #197 e reconciliar main sem sobrescrever diferenças.
