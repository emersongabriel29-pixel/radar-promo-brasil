# Controle de mudanças e documentação obrigatória

## Continuidade do site público — 02/12/2026

Ver CONTINUIDADE-SITE-2026-12-02.md. Conversão centavos/reais corrigida no site e candidato de filtro global v4 testado. Implantação do feed foi rejeitada pela revisão automática e exige autorização explícita; versão efetiva continua v3. Testes: site 27 de código/API e 21 de navegador; principal 261 e três. Sem mensagens reais, atualização de histórico ou deploy Hatchable. Rascunho documental; divergências anteriores preservadas.

## APK integrado ao ZIP — 01/12/2026

APK0.4.0/code6 de teste publicado com assinatura original;107Flutter/259Node/3e2e aprovados, download público e SHA256 verificados. Código bd9421b8, documentação 5c90700a; distribuição v0.4.0-teste no radar-promo-ofertas-apk. Relatório: ANDROID-INTEGRACAO-ZIP-2026-12-01.md. Sem deploy/backend/banco/credenciais alterados; versão de teste, instalação em aparelho pendente. Documento novo espelhado byte a byte; índices anteriores preservados, sem sincronização bidirecional automática.

## Auditoria do site público — 01/12/2026

Ver AUDITORIA-SITE-2026-12-01.md neste diretório. Revisadas 25 áreas; 20 testes de código/API, 18 de navegador e cinco de regras Firestore aprovados localmente; npm audit sem vulnerabilidades conhecidas. Relatório e referências são rascunhos privados, sem deploy. Login/push reais, preços atuais, domínio, privacidade e operação continuam pendentes de homologação. Preservadas as diferenças anteriores destes espelhos com o GitHub.

## Site público externo — 01/12/2026

O repositório radar-promo-blog foi definido como interface para visitantes, consumindo o feed Supabase existente. Consulte SITE-PUBLICO-2026-12-01.md neste diretório. Integração de leitura testada; lançamento público, preços atualizados, login/push e auditoria de dependências pendentes. Nenhum deploy do painel nesta tarefa. Preservadas as divergências documentais anteriores com o GitHub.

APK de teste0.3.2+5 gerado por solicitação explícita posterior: run45970410330 aprovado, assinatura original preservada e verificada;83.201.166bytes. Download/checksum/limitações em APK-TESTE-0.3.2-2026-11-27.md. Gatilho pontual retirado; auditorias comuns continuam sem APK automático. Não é homologação das25auditorias ou release definitivo.

Continuidade27/11 verificada: código b815134, fonte0.3.2+5, chave existente recuperada/validada localmente e guard de release sem fallback debug. Flutter99/Node259/e2e3, recursos e verificações Gradle aprovados; acessibilidade ampliada e preço anterior corrigido. Resultados atuais em ANDROID-25-EXECUCAO-INTEGRAL.md. Sem APK ou deploy; quota429 permanece.

## Execução integral das 25 áreas Android

Tema, navegação, busca, cupons, catálogo real na mesma função Supabase v3, responsividade e evidências de widgets. Código 4e4c957 aprovado: Flutter99/Node259/e2e3/aapt2. Matriz em ANDROID-25-EXECUCAO-INTEGRAL.md; 18 parciais,5 aguardando validação,2 bloqueadas. Hatchable v674/v3 sem deploy; documentação apenas. Nenhum APK novo.

## Continuidade — 26/11/2026

Corrigidos Retry-After em data HTTP/503 e prazos longos, além da preservação de favoritos ilegíveis. Código f7542f8, PR #221: 69 testes Flutter e CI geral aprovados. Sem APK, deploy ou mutação de dados de produção. Evidências em ANDROID-AUDIT-2026-11-26.md.

## 26/11/2026 — auditoria Android no PR #221

Correções Flutter, recuperação do feed Supabase, recursos de launcher e testes registrados em ANDROID-AUDIT-2026-11-26.md. Nenhuma mutação de banco, alteração de segredo, publicação de ofertas/mensagens ou APK intermediário. Atualizações documentais salvas em rascunho; sem deploy Hatchable. Preservadas as demais entradas deste documento.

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


## Regra adicional do titular — 08/11/2026

Toda atualização deve ser refletida no GitHub **e** no Hatchable. Comparar os arquivos relevantes, preservar divergências válidas e registrar commit GitHub, versão Hatchable, testes e resultado. Uma atualização somente no GitHub, inclusive esta proposta em branch, permanece PARCIAL e NÃO SINCRONIZADA até a aplicação e validação no Hatchable. Não substituir a hospedagem por outra plataforma. Sem acesso ao Hatchable, manter proposta em rascunho e registrar o bloqueio, sem declarar atualização concluída nem fazer merge/deploy por inferência. Documentos internos devem usar destino privado compatível; nunca copiar para public/ como atalho.


## Adendo de remediação — 08/11/2026

Remediação 08/11: contratos AliExpress, proteção de medicamentos em todos os caminhos, opt-in da extensão, inbox persistente 068, retry/backpressure e backup v2; documentação e testes na mesma alteração. Consulte REMEDIACAO-AUDITORIA-2026-11-08.md para riscos, evidências, rollback e bloqueios.


| 2026-11-12 | Bloqueio global de medicamentos e quarentena de roteamento por categoria | product-safety 1.3.0, classifier 1.6.0, Lomadee link queue, elegibilidade universal, promoção legacy Telegram, painel BLOCKED_SAFETY/BLOCKED_ROUTING | Dry-run Hatchable ok=true, 0 erros/avisos; 75 ofertas medicamentosas rejeitadas, 86 publicações pendentes em BLOCKED_SAFETY; 38 publicações incompatíveis em BLOCKED_ROUTING; cinco classificações corrigidas; 10 publicações medicamentosas já enviadas preservadas como PUBLISHED | PR #200, branch codex/safety-routing-fixes-20261112; testes ampliados em lib/category-classifier.test.js | draft v669 → proposta v670 | CI npm test, npm audit e Playwright E2E aprovados; PR #200 merged em 8e33ea41130beedf59f8fb24d69a61abb19ff66d; Hatchable v670 LIVE; CI build/npm test/npm audit/Playwright E2E aprovados; smoke test pós-deploy bloqueado por HTTP 429 usage_limit (quota mensal de banco 2,0h); nenhum worker ou mensagem externa acionado |

| 2026-11-16 | Preparação de URLs assinadas no feed para o aplicativo independente | api/public/offers-feed.js, lib/feed-images.js e documentação | Fonte original consultada: 10.360 ofertas preservadas; testes CI pendentes; execução Hatchable bloqueada por quota | PR 202, commit de código desta rodada | WIP sobre v671; sem novo deploy neste registro | Correção preparada; consultar adendo final de implantação |


## Comunidade Android — 17/11/2026

Código b4991b7; 10 testes Flutter, 258 unitários e 6 de navegador aprovados. Sete arquivos de código equivalentes no WIP. Publicação bloqueada pela revisão automática de aprovação; Radar v672 e Ofertas v2 preservadas. Nenhum APK. Detalhes em COMUNIDADE-ANDROID-2026-11-17.md.

| 2026-11-20 | Publicação específica autorizada da comunidade Android | Ofertas v3; sete arquivos de código e documentação privada | Dry-run zero erros; manifesto equivalente ao GitHub; CIs 44226053359 e 44226053347 aprovadas; leituras pós-deploy 429 usage_limit | Código b4991b7; HEAD anterior d6b82af; commit documental desta publicação | Ofertas v3 live; Radar v672 preservado | Sem APK; quota, visibilidade personal, push e homologação real pendentes; ver DEPLOY-OFERTAS-V3-2026-11-20.md |

| 2026-11-20 | APK de teste expressamente solicitado e entregue | Flutter ARM64 0.3.0+3 | Actions 44727253742, 10 testes e assinatura/launcher aprovados; hash local igual ao CI | Fonte 72d07d9; commit documental 82ca19dfa1c04a281db361c713d4d9be65824643 | Ofertas v3 e Radar v672 preservados | Arquivo entregue; integração real e aparelho não homologados |

| 2026-11-20 | Conclusão da auditoria completa do aplicativo e regressões corrigidas | 30 áreas; filtro ID, versão nativa, preços/datas, categorias, privacidade e fonte ampliada | Fonte a132abd: Flutter 44732326516 (15 testes + build debug); web 44732326723 (260 unitários, 6 navegador, build/audit sem vulnerabilidades reportadas); dry-run original zero erros/avisos | a132abde3475a0c4a05f3a28563761de458d6263; commit documental desta conclusão | Radar v672 e Ofertas v3 preservados; filtro ID preparado no WIP | Reprovado para produção: API429, visibilidade, migração parcial, assinatura/push e homologação pendentes; APK instalado não alterado |

| 2026-11-20 | APK 0.3.1+4 entregue com assinatura persistente local | Fonte c050315; documentação 908980c | Actions 44792133980 e verificação v2/v3 aprovadas | v672/v3 preservadas | Sem teste físico; push/exclusão/moderação e backend online pendentes |
