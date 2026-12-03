# Auditoria do site público Radar Promo Brasil — 01/12/2026

## Escopo e conclusão

Foram revisadas 25 áreas do site `radar-promo-blog` e da sua conexão de leitura com o Radar. Foram corrigidos problemas de segurança, privacidade, busca, formulários, persistência e acessibilidade. Os testes locais passaram. **O site ainda não está homologado para lançamento público**: preços do feed, autenticação externa, entrega de push, domínio, privacidade e operação de hospedagem exigem validações adicionais.

Este documento não audita o APK Flutter nem declara concluídas as auditorias históricas do aplicativo. Não foi feito deploy do painel administrativo ou do site. Não foram executados workers, publicação de ofertas, envio real de mensagens/push ou migração de dados/segredos.

## Fontes de verdade e impacto

- Site: GitHub `emersongabriel29-pixel/radar-promo-blog`, branch main, baseline `2fddd6c7cf71f0d3dd3f392b9d6f14d7bea258d5`.
- Sistema principal: GitHub `emersongabriel29-pixel/radar-promo-brasil`, baseline `43faf0adc42e3f2ab05bf8018ff3b95863a23228`; somente documentação alterada nesta tarefa.
- Implantação administrativa consultada: Hatchable v674 LIVE; permanece nessa versão. Os espelhos documentais anteriores de índice/controle diferem do GitHub e foram preservados.
- Feed: Edge Function Supabase `radar-offers-feed`, contrato existente v3. Nenhuma mudança na função, banco, RLS ou critérios de aprovação/preço foi aplicada.
- Alterações do site são aditivas ou correções locais. APIs de leitura existentes e links/SubIDs foram preservados. A confirmação de posse da inscrição push passa a ser obrigatória; o navegador do próprio site foi atualizado na mesma alteração. Clientes antigos precisam atualizar o site.
- O snapshot HTML de referência recebido no ZIP foi movido de public/ para docs/references/pelando-importado.html, sem mudar seus bytes. Não é mais entregue como conteúdo ativo pelo servidor do site. O vídeo vazio recebido foi preservado, sem inventar conteúdo.

## Matriz das 25 áreas revisadas

“Validado” significa aprovado nas verificações explicitadas, não garantia universal de ausência de falhas. “Parcial” identifica o que depende de validação externa ou não foi comprovado.

| Nº | Área | Resultado e evidência |
|---|---|---|
| 01 | Identidade e preservação | Validado: repositórios e funções distintos; sem substituição do painel, dados ou APK. |
| 02 | Arquitetura e runtime | Validado localmente em Node 24; instalação por npm ci, TypeScript e build Vite/PWA passaram. Dockerfile revisado; imagem Docker não construída por indisponibilidade do Docker. |
| 03 | Dependências e cadeia de instalação | Corrigido e validado: npm audit passou com zero vulnerabilidades conhecidas. Overrides exatos para gRPC 1.14.7, glob 15.0.0 e minimatch 11.0.10. Compatibilidade exercitada por build e testes; não houve downgrade do Firebase. |
| 04 | Segredos e logs | Corrigido: mensagens de erro Firebase deixaram de incluir email, UID, providers e caminho privado. Nenhum segredo foi adicionado. A configuração web pública do Firebase não é credencial administrativa. Revisão estática não equivale à inspeção de todos os segredos da hospedagem. |
| 05 | HTTP, CSP e tratamento de erros | Corrigido/testado: CSP com nonce no callback OAuth, bootstrap de tema externo, JSON inválido/grande sem stack, APIs inexistentes em JSON 404, assets ausentes em 404 e proxy confiável configurável. |
| 06 | OAuth Instagram | Corrigido/testado localmente: state associado a cookie HttpOnly/SameSite, callback com origem exata, remetente do popup conferido, token fora da URL da consulta de perfil e timeouts. Login real com Meta não homologado. |
| 07 | Firebase Auth e autorização | Cinco cenários no emulador validaram leituras/escritas permitidas e negadas, isolamento por usuário, propriedade, pais, timestamps e contador. Regras efetivas implantadas e provedores reais não confirmados. |
| 08 | Dados pessoais no navegador | Corrigido: resultados da conta autenticada não são gravados nos caches de convidado; troca de usuário restaura/limpa o estado pertinente e ignora callbacks anteriores. Favoritos continuam locais ao navegador, sem promessa de sincronização na conta. |
| 09 | Posse de inscrições push | Corrigido/testado: sync, teste e remoção exigem chave de posse; inscrição existente não pode ser sobrescrita por quem só conhece endpoint. Hosts privados/fora da allowlist são recusados. Não houve envio de push nos testes. |
| 10 | Durabilidade e retries de push | Corrigido: chave VAPID sem env persiste em arquivo privado 0600, chaves parcialmente configuradas causam erro explícito, dedupe ocorre após sucesso, verificações não se sobrepõem e capacidade não expulsa inscrições silenciosamente. Entrega real e múltiplas réplicas não homologadas. |
| 11 | Feed público e integridade | Contrato testado: links e SubIDs preservados byte a byte; JSON inválido não vira feed vazio; timeout, cache, coalescência, Retry-After e capacidade concorrente limitados. Banco mantém 10.360 ofertas, mas zero preços verificados no intervalo atual. |
| 12 | Segurança Supabase | Consulta de issues de segurança retornou checks completos, sem findings em warning/critical. Não é prova isolada do funcionamento ponta a ponta; não foram alteradas políticas/tabelas. |
| 13 | Catálogo global | Corrigido/testado: /api/catalog consulta catalog=1 no feed e pagina categorias/lojas; lista não depende somente das ofertas da página carregada. |
| 14 | Busca e concorrência | Corrigido/testado no navegador: consulta cancelada/resposta antiga não substitui termo atual. GET de ofertas deixou de contabilizar novamente a busca já enviada pelo POST explícito de tendências. |
| 15 | Paginação, filtros e ordenação | Paginação deduplica sem perder cards anteriores; parâmetros de ordenação/categoria chegam ao feed. Parcial: filtro multiloja ainda opera nas ofertas carregadas, conforme informado na interface. Contagens por loja não representam todo o catálogo. Filtro multiloja global exige ampliação do contrato do backend. |
| 16 | Cards, imagens e links | Validado nos cenários de viewport, links HTTPS de saída e fallback de imagem. Referência HTML de terceiros fora da entrega pública. Falha real de CDN e origem de cada imagem não homologadas individualmente. |
| 17 | Preços e valores de formulário | Corrigido/testado: formatos brasileiros e decimais, teto de 1 milhão e rejeição de separadores inválidos sem parseFloat truncar silenciosamente. Não se inventaram preços/estoque. |
| 18 | Cupons e clipboard | Corrigido/testado: recusa de clipboard não mostra “copiado”; formulários aguardam confirmação e mantêm campos em falha. Códigos informados no feed não comprovam aceitação/validade na loja; checkout real não executado. |
| 19 | Favoritos e cache local | Testado: salvar e recarregar mantém favoritos; JSON corrompido não derruba a página. Armazenamento local não é backup nem sincronização entre dispositivos. |
| 20 | Alertas e fluxos de erro | Testado: criar/remover alerta local e preço inválido; edição/criação na nuvem aguardam confirmação e preservam campos após erro. Recursos pessoais na conta real dependem de Firebase configurado e domínio autorizado. |
| 21 | Navegação e responsividade | Testado em 360, 768 e 1440 px, claro/escuro, sem overflow horizontal nos cenários; navegação de cupons/lojas exercitada. Safe area e espaço inferior adicionados. São viewports Chromium, não aparelhos Android/iOS reais. |
| 22 | Acessibilidade | Corrigido/testado: botão de atualizar nomeado, foco contido/restaurado nos modais, Escape, foco visível, alvos de controles e contraste. Axe não encontrou violações nos seis cenários de layout. Não equivale à certificação WCAG ou auditoria manual com leitor de tela. |
| 23 | Desempenho | Bundle principal caiu de aproximadamente 955 KB para 380 KB (106 KB gzip), com Firebase assíncrono em chunk separado. Chunk Firebase permanece ~578 KB (174 KB gzip), ainda produzindo aviso do Vite. Core Web Vitals em produção, rede móvel e otimização das imagens permanecem sem medição. |
| 24 | PWA, offline e notificações | Testado em navegador: shell abre offline e CacheStorage não contém respostas /api/. Manifest/ícones gerados; worker não navega para protocolos inseguros e diferencia origem com URL. Push real com navegador fechado e instalação em aparelhos continuam pendentes. |
| 25 | Operação, documentação e lançamento | Documentação versionada e relatório espelhado como rascunho no Hatchable. Sem deploy ou alteração de cron. Pendências: domínio/HTTPS, proxy, volume durável, política de privacidade/termos, canal de direitos/exclusão e homologação autorizada de provedores/push. |

## Verificações executadas

- npm ci --ignore-scripts --no-audit --no-fund: aprovado; lockfile reproduzido.
- npm run lint: aprovado (TypeScript).
- npm test: 20 testes aprovados, zero falhas, incluindo servidor HTTP iniciado localmente com estado temporário isolado.
- npm run build: aprovado, com aviso de tamanho do chunk Firebase. Assets compilados permanecem fora do versionamento. O scanner Tailwind exclui docs/ e tests/, evitando que o HTML arquivado altere o CSS do produto.
- npm audit --audit-level=moderate: aprovado, zero vulnerabilidades conhecidas nas dependências instaladas.
- npm run test:e2e: 18 testes aprovados. Playwright 1.65.1 usou Chromium headless 141.0.7390.37, pois o download padrão de Chromium 159 não estava disponível neste ambiente. Caminho selecionado por CHROMIUM_PATH; CSP continuou ativa nos testes. Axe foi executado via instrumentação do teste, sem liberar inline scripts para o produto.
- npx --yes firebase-tools@15.11.0 --config firebase.audit.json --project demo-radar-audit emulators:exec --only firestore 'npm run test:rules': cinco testes aprovados no emulador local, sem contato com banco de produção.
- A suíte do navegador utiliza ofertas de contrato somente nas rotas interceptadas pelo teste; nada foi persistido no Radar. O teste offline abre o servidor local e consome somente leituras reais.
- O teste de push usa endpoint fictício sem alertas, executa apenas operações locais e tentativas de envio sem autorização (negadas antes do sender). Nenhum envio positivo foi realizado.

Resumo reproduzível: [evidências no repositório do site](https://github.com/emersongabriel29-pixel/radar-promo-blog/blob/main/docs/evidence/audit-2026-12-01.json).

## Pendências para homologação

1. Revalidação oficial dos preços pelo fluxo operacional do Radar. Não remover a regra atual nem transformar ofertas antigas em verificadas por SQL. Um worker pode causar publicação real; não foi acionado nesta auditoria.
2. Domínio/hospedagem Node e HTTPS, APP_URL exato, TRUST_PROXY restrito ao proxy da hospedagem, volume durável privado e teste de recuperação. Estado em arquivo exige instância única ou coordenação externa para múltiplas réplicas.
3. Validar login Google/Facebook/X/Instagram com contas autorizadas e domínios/provedores configurados; confirmar regras Firestore efetivamente publicadas. Não unificar contas Firebase com contas administrativas sem planejamento de identidade e migração autorizado.
4. Homologar entrega de push com autorização explícita, chave persistente, consentimento do navegador e comportamento em aparelho real/reinício. Chaves existentes de produção não foram alteradas.
5. Definir e publicar política de privacidade/termos reais, identificação do responsável e canal para direitos/exclusão. Esta auditoria técnica não declara conformidade jurídica.
6. Ampliar contrato de filtro multiloja global e medir desempenho em produção. Não confundir catálogo completo com resultados globais de filtros locais.

## Arquivos e recuperação

Mudanças principais: server.ts; lib/radar-feed.js, site-security.js e vapid-keys.js; src/App.tsx; clientes Firebase/push; componentes de conta, alertas, cupons e cards; validação local/preço; hook de foco; CSS; index/tema; config Vite; dependências/lockfile; suites de teste; documentos.

Originais preservados no histórico da baseline; o snapshot HTML foi movido, não descartado. Não há migração de banco ou segredo para reverter. Para rollback, reverter o commit desta auditoria no repositório do site e reimplantar apenas o site com a versão anterior. Isso também reintroduziria falhas de segurança corrigidas; revisar o motivo antes de usar rollback.

O arquivo privado runtime/vapid-keys.json NÃO deve ir para GitHub ou pasta pública. Backup/recovery do volume deve preservar esse arquivo. Copiar apenas arquivos públicos ou frontend para o Hatchable não implanta o servidor Express nem suas rotas. A plataforma administrativa permanece v674 e os espelhos documentais são rascunhos, sem afirmação de sincronização bidirecional automática.
