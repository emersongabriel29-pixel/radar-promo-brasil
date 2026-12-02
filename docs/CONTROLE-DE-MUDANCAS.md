# Controle de mudanças e documentação obrigatória

Correção de fidelidade ao design enviado (02/12): [referência, impacto e validação](./ANDROID-DESIGN-FIEL-2026-12-02.md). Design aplicado e APK0.4.1+7 de teste publicado;113Flutter/266Node/3e2e e download sem login aprovados. Instalação em aparelho pendente.

Integração Android do ZIP em01/12/2026: APK0.4.0/code6 publicado e download público/checksum verificados;107Flutter/259Node/3e2e aprovados. Alertas por loja, cupons pessoais e diretório informativo; backend e assinatura mantidos. [Impacto, testes e entrega](./ANDROID-INTEGRACAO-ZIP-2026-12-01.md).

## 27/11/2026 — APK novo explicitamente solicitado

Compilado0.3.2+5 de teste, commitb7a1c6e/run45970410330 aprovado;99testes e Gradle aprovados. Builddebug assinado localmente com a chave original; certificado/manifesto/ZIP/alinhamento conferidos.83.201.166bytes. Sem homologação em aparelho/produção. Gatilho pontual removido; auditorias sem APK automático. Resultados e SHA256 em APK-TESTE-0.3.2-2026-11-27.md. Sem mudanças em banco/backend/credenciais.

## 27/11/2026 — versão, assinatura e acessibilidade

Fonte0.3.2+5; release exige chave existente com certificado fixado, sem fallback debug. Workflow final manual APK/AAB desativado por padrão; CI testa guard sem gerar app. Preço anterior legível nos dois temas; ciclo de vida do teste semântico corrigido. Código b815134:99Flutter/259Node/3e2e e verificações Gradle aprovados. Chave original validada localmente, sem valores privados no código/logs. Relatório completo em ANDROID-25-EXECUCAO-INTEGRAL.md; Hatchable674/3 sem deploy e quota429 permanece.

## Continuidade integral das 25 auditorias Android

Registro vigente em ANDROID-25-EXECUCAO-INTEGRAL.md, PR #221. Executadas quatro etapas: tema/contraste/movimento, navegação/busca/cupons, catálogo somente leitura na função Supabase existente v3 e jornada/responsividade/evidências. Flutter99, Node259 e e2e3 aprovados no CI; recursos Android compilados sem APK. Nenhum dado, credencial, assinatura ou backend Hatchable alterado. Inventário, impacto, testes e rollback constam no documento por etapa.

## 26/11/2026 — continuidade: espera HTTP do feed

Após 68 testes Flutter aprovados para a espera HTTP, corrigido descarte silencioso de favoritos ilegíveis/sem ID: strings originais são mantidas na chave saved_offers ao editar registros válidos. Teste específico adicionado; sem migração ou nova chave. Consultar resultados da rodada seguinte no relatório.

Retomada a partir de cae1fbf no PR #221. O serviço Flutter passa a respeitar Retry-After em segundos ou data HTTP, sem reduzir a espera válida para uma hora; 503 com esse cabeçalho também é respeitado. Falhas concorrentes não encurtam uma pausa já estabelecida, e a mensagem mantém o motivo correto. Somente cliente, testes e documentação; sem alterações em endpoint, backend, banco, chaves ou APK. Resultados atuais e rollback na seção de continuidade de ANDROID-AUDIT-2026-11-26.md.

## 26/11/2026 — auditoria Android em andamento

Branch fix/android-consolidation-20261126, PR #221. Inventário, análise de impacto, recuperação do endpoint público Supabase, bloqueio de APK intermediário no workflow legado e ajustes de tema/toque documentados em [ANDROID-AUDIT-2026-11-26.md](./ANDROID-AUDIT-2026-11-26.md). Backend e dados sem alterações; Hatchable v674/v3, sem deploy. Testes locais Flutter bloqueados pela revisão automática; consultar resultados de CI antes de homologar. Rollback por revert.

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

02/12/2026 — correção da fidelidade visual concluída no código e testada:113Flutter/266Node/3e2e, npm audit0; APK0.4.1+7 compilado em d4fb9576, assinado com a identidade original e publicado em v0.4.1-teste no repositório de distribuição. Download sem login/tamanho/SHA256 verificados no run46856834693. Evidências e limitações em ANDROID-DESIGN-FIEL-2026-12-02.md. Gatilho pontual retirado; sem deploy ou mudança de dados/segredos. Validação em aparelho e integral das25auditorias permanecem pendentes.
