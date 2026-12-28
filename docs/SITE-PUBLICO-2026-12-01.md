# Site público — integração Radar Promo Brasil

## Auditoria do site público — 01/12/2026

Ver AUDITORIA-SITE-2026-12-01.md neste diretório. Revisadas 25 áreas; 20 testes de código/API, 18 de navegador e cinco de regras Firestore aprovados localmente; npm audit sem vulnerabilidades conhecidas. Relatório e referências são rascunhos privados, sem deploy. Login/push reais, preços atuais, domínio, privacidade e operação continuam pendentes de homologação. Preservadas as diferenças anteriores destes espelhos com o GitHub.

Nota de reconciliação (28/12/2026): as oito vulnerabilidades relatadas no corpo deste documento foram corrigidas depois, conforme "Auditoria posterior" e "Estado posterior" no fim deste mesmo documento; o corpo fica como registro de 01/12/2026.

Atualizado em 01/12/2026. Este repositório (`radar-promo-blog`, main) é a interface destinada ao público externo. O sistema administrativo e as integrações de afiliados continuam em `emersongabriel29-pixel/radar-promo-brasil`.

## Fluxo e responsabilidade

Navegador → GET /api/offers no servidor do site → Edge Function pública `radar-offers-feed` no Supabase do Radar. Não há acesso direto às tabelas nem credencial administrativa no site. Links de afiliados e SubIDs HTTPS são preservados byte a byte. Busca, categoria, paginação e ordenação usam o contrato existente do feed.

`lib/radar-feed.js` centraliza as consultas da vitrine e dos alertas existentes: timeout, validação de JSON, cache de 30 segundos, limite de 100 entradas, compartilhamento de chamadas simultâneas e espera após 429/503. Falhas são explícitas; não são convertidas em sucesso vazio. Dados vazios legítimos continuam vazios. Nenhum dado é gravado no Radar nem mensagens são enviadas por essa integração de leitura.

O mapa de marketplaces informa conectores previstos, sem declarar validação das contas. `/api/integrations` identifica ambos os repositórios e o público da aplicação; não fornece credenciais. Rotas administrativas do Radar não são encaminhadas ao navegador.

## Execução

Node.js 24, `npm ci`, `npm run lint`, `npm test`, `npm run build`, `npm run start:prod`. O npm/package-lock.json é a referência de instalação; bun.lock é o arquivo histórico recebido no ZIP e não foi regenerado nesta tarefa. Vite requer esbuild compatível (^0.28.2).

RADAR_OFFERS_FEED_URL é opcional e tem o endpoint público do Radar como padrão. Somente URLs HTTPS sem credenciais ou parâmetros são aceitas. Não configurar token administrativo nessa variável. APP_URL precisa corresponder ao domínio público definitivo. Segredos Meta e VAPID permanecem no ambiente do servidor, nunca no GitHub. Para um container, usar o Dockerfile e persistir `/app/runtime`. O container foi preparado, mas não foi construído nesta sessão.

O runtime Express não pode ser copiado diretamente para o runtime de funções do Hatchable. A hospedagem pública exige ambiente Node.js ou adaptação específica de todas as rotas, sem remover recursos existentes. Não foi criado um domínio nem realizado deploy nesta tarefa.

## Identidade e recursos pessoais

Firebase Auth/Firestore existentes foram preservados. Login social, alertas pessoais e cupons salvos NÃO estão unificados com as contas administrativas do Radar. Antes do lançamento, validar domínio autorizado, provedores OAuth, regras Firestore e usuários reais autorizados. Nenhum usuário/dado/segredo foi migrado. Push exige VAPID persistente e validação de entrega autorizada, ainda pendentes.

## Evidências de 01/12/2026

- Sistema principal GitHub antes da tarefa: `1adc8791bd488c4f20a561ee9f10a852b6b257f3`; Hatchable v674 LIVE. Feed e helper de imagens comparados sem divergência no conteúdo.
- Site antes da tarefa: `c43941b70416ff920d461937039bcd54d2717519`.
- Supabase Edge Function radar-offers-feed v3: HTTP 200, zero ofertas públicas; banco consultado contém 10.360 ofertas, com zero preços oficiais válidos na janela de 24 horas para o feed. Regra existente preservada; estoque de dados não foi apagado nem promovido artificialmente.
- TypeScript/lint e build Vite/PWA aprovados. Bundle principal ~953 KB antes do gzip: otimização pendente.
- Seis testes aprovados: preservação de links/SubIDs, parâmetros, cache/concorrência, feed vazio, resposta inválida, 429/backoff, timeout, falha de rede e configuração insegura.
- Smoke local com Node 24 em produção: GET /, /api/health, /api/integrations, /api/offers?limit=1 retornaram HTTP 200. Consulta ao feed real, sem mutações nem envio de push.
- npm audit --audit-level=moderate: falhou com 8 vulnerabilidades (4 altas, 4 moderadas) nas cadeias Firebase/gRPC e PWA/Workbox/glob/minimatch. Não aplicado downgrade/force automático. Bloqueador de homologação pública até correção e regressão.
- Não existe script test:e2e no pacote importado; navegação/login em navegador público não homologados.

## Implantação e recuperação

Integração de leitura testada localmente; lançamento público pendente. Hatchable principal permanece na v674, com documentação desta tarefa espelhada como rascunho privado, sem deploy do painel. Alterações válidas do painel não foram substituídas. Os espelhos anteriores de INDICE.md e CONTROLE-DE-MUDANCAS.md divergem do GitHub; foram preservados, acrescentando somente as referências desta tarefa. O documento novo é espelhado integralmente. Não há sincronização bidirecional automática confirmada.

Rollback do site: reverter o commit desta integração, mantendo o commit de importação c43941b. Não há migração de banco ou alteração de segredo para reverter. Os commits definitivos são identificados no histórico dos dois repositórios.


## Auditoria posterior

O estado técnico atualizado está em [AUDITORIA-SITE-2026-12-01.md](./AUDITORIA-SITE-2026-12-01.md). As oito vulnerabilidades do registro anterior foram corrigidas; auditoria npm posterior com zero vulnerabilidades conhecidas. Verificações locais aprovadas não substituem os testes reais de domínio, provedores de login, preços e push. Sem deploy nesta tarefa.


Estado posterior: [continuidade em 02/12/2026](./CONTINUIDADE-SITE-2026-12-02.md). A conversão monetária do site foi corrigida; o filtro global depende da implantação explicitamente autorizada do candidato v4.
