# Continuidade do site público — 02/12/2026

## Resultado concreto

Correção monetária e preparação do filtro global implementadas no site. Páginas de privacidade/condições e verificação de configuração de lançamento preparadas. O feed Supabase v4 foi desenvolvido e testado, mas **não foi implantado**: a revisão automática rejeitou a substituição do endpoint de produção por falta de autorização explícita para esse deploy. O feed permanece na v3 e o site mantém fallback explícito para filtro local nessa versão.

O site público continua sem implantação. Nenhuma oferta, mensagem ou notificação real foi enviada. Não foram alterados dados de produção, credenciais, RLS, filas, schedulers ou assinatura/identificador de aplicativo.

## Fontes de verdade

- Site: `radar-promo-blog/main`, baseline `3b07aa8d48e51f044a9ff17c652ed95f3ae3f8c0`.
- Radar principal: `radar-promo-brasil/main`, baseline `4fe2b8a25c60848e5e1b209dab690adc0b45ae12`.
- Feed efetivo: Supabase `radar-offers-feed` v3; fonte recuperada diretamente da função. Snapshot integral guardado em `docs/snapshots/radar-offers-feed-v3/` no repositório principal.
- Candidato v4: `supabase/functions/radar-offers-feed/` no repositório principal. O helper do feed privado Hatchable não foi alterado.
- Hatchable principal: v674; espelhos documentais atualizados apenas como rascunho privado. Diferenças históricas dos índices foram preservadas, sem sincronização automática presumida.

## 1. Correção da unidade monetária

O banco do Radar e o feed v3 armazenam/transmitem `currentPrice` e `originalPrice` em centavos. A interface do site interpreta seus preços em reais. A integração anterior não efetuava essa conversão, o que multiplicaria os preços exibidos por 100 quando houvesse ofertas.

`lib/radar-feed.js` agora converte centavos para reais na fronteira do site. Um valor upstream `19990` resulta em `199.90` para apresentação. Feed sem metadado é tratado como o contrato legado em centavos; `priceUnit=BRL_CENTS` também é convertido, e `priceUnit=BRL` não sofre nova divisão. Unidade desconhecida gera erro explícito. Resposta do servidor do site informa `priceUnit=BRL`.

**Compatibilidade:** valores do endpoint Supabase existente não foram alterados. O candidato v4 mantém os valores em centavos e adiciona metadados `currency=BRL`, `priceUnit=BRL_CENTS`, `contractVersion=4`. Assim, não se muda a unidade esperada por clientes legados ou APK. Links de afiliado e SubIDs permanecem byte a byte.

## 2. Filtro global, compatibilidade e paginação

O candidato v4 aceita parâmetros `store` repetidos (até 20 valores de até 80 caracteres), junto com busca, categoria, ID, ordenação e paginação. Filtro é parametrizado no SQL, aplicado antes de LIMIT/OFFSET e isolado na conta já definida pelo contrato original. Nomes de lojas são normalizados; aliases Magalu/Magazine Luiza e Mercado Livre/Meli são previstos. Critérios de status e comprovação de preço foram preservados.

Contagem e resultados usam os mesmos filtros. Página além do último resultado mantém o total correto, em vez de zerá-lo. Falhas do banco não têm cache público e não expõem detalhes.

O site envia as lojas ao backend e reinicia a página ao mudar a seleção. Só anuncia filtro global se a resposta comprovar `contractVersion>=4`. Enquanto a função permanece na v3, o site conserva o filtro local e informa sua limitação. Não se declarou como implantada a funcionalidade apenas testada localmente.

## 3. Preços reais: diagnóstico sem publicar

Consultas agregadas read-only no Supabase confirmaram 10.360 ofertas e nenhum registro em `offer_price_history`, não apenas ausência de registros recentes. As credenciais de vários provedores aparecem como cadastradas/validadas; isso não comprova a operação completa.

Foi executada uma consulta real, somente de leitura, pela API oficial Lomadee usando o helper existente e a configuração segura do projeto. Uma amostra encontrou correspondência exata de produto e confirmou preço atual; retornaram 50 produtos na busca. Nenhuma confirmação foi gravada no histórico e nenhum preço/estado/mensagem foi alterado.

A gravação de verificações poderia liberar publicações já configuradas. Por isso a consulta não chamou o worker de reconciliação nem os dispatchers. A revalidação persistente exige decisão explícita sobre seu impacto nas publicações; não se forjou `OFFICIAL_API` por SQL e não se removeu a regra de preço verificado.

## 4. Privacidade e configuração de lançamento

Novas rotas `/privacidade` e `/termos` utilizam `PUBLIC_CONTROLLER_NAME` e `PUBLIC_CONTACT_EMAIL`, escapam os dados configurados e descrevem o uso técnico existente de Firebase, dados locais, buscas, push e links de afiliados. Não enviam emails; fornecem contato mailto para uma solicitação iniciada pelo visitante. Não se implementou exclusão automática da conta nem se declarou conformidade jurídica.

Os links estão no rodapé. Sem responsável/email reais, as páginas respondem 503 de configuração, evitando publicar identidade fictícia. A identificação e o contato foram solicitados ao usuário e ainda não foram fornecidos nesta tarefa. O conteúdo deve ser revisado pelo responsável antes do lançamento.

`npm run check:launch` lista configurações ausentes sem revelar seus valores. Detecta build, URL HTTPS, contato e chaves VAPID persistentes. Configuração completa continua distinta de homologação de OAuth, Firebase, notificações, durabilidade e preços reais.

A consulta atual retornou ausentes: `PUBLIC_CONTROLLER_NAME`, `PUBLIC_CONTACT_EMAIL`, `APP_URL`, `PERSISTENT_VAPID`. Isso não significa exclusão/alteração de segredos de produção; são verificações no checkout local sem configuração de hospedagem.

## 5. Hospedagem

O site continua usando Node 24/Express e armazenamento privado para estado/VAPID. Os Sites disponíveis usam Workers, portanto uma publicação somente do frontend não implantaria todas as rotas atuais. O Render foi identificado como alternativa Node, mas sua conexão foi recusada pelo usuário nesta tarefa e não foi utilizada. Nenhuma conta/serviço pago foi contratado e nenhuma arquitetura substituta foi criada para aparentar conclusão.

Permanece necessário selecionar ou disponibilizar hospedagem compatível, com HTTPS e persistência, ou autorizar uma adaptação integral de runtime que preserve e teste todos os recursos. Não há URL pública nova para informar nesta etapa.

## 6. Segurança e testes

Uma vulnerabilidade alta de `ws`, transitiva de `@google/genai` no repositório principal, foi corrigida no lockfile: 8.21.3 → 8.23.1, dentro da versão principal. Não houve mudança de versão do SDK principal ou de segredo. Esse ajuste de dependência do checkout não altera por si só o runtime implantado no Hatchable.

- Site: TypeScript e build Vite/PWA aprovados; 27 testes de código/API e 21 testes Chromium aprovados; npm audit com zero vulnerabilidades conhecidas.
- Radar principal: build verificou 215 arquivos JavaScript; 261 testes de código e três testes Chromium passaram; npm audit com zero vulnerabilidades conhecidas.
- Entre os testes do principal, sete cenários novos usam PostgreSQL em memória (PGlite) para a query do candidato v4: centavos, isolamento, SQL parametrizado, múltiplas lojas antes da paginação, contagem em página vazia, catálogo e erros privados.
- Testes adicionais do site cobrem conversão monetária uma única vez, unidade desconhecida, parâmetros de lojas, fallback explícito do feed v3 e privacidade não configurada.
- Smoke real do servidor local contra o feed efetivo: `/api/offers?limit=1` retornou 200, `priceUnit=BRL`, `globalStoreFilter=false` e zero ofertas; `/api/catalog` retornou 200. Nenhuma oferta de teste foi inserida em produção.
- Chromium headless 141.0.7390.37 foi utilizado por caminho explícito. Testes do painel principal usam banco em memória e scheduler desligado; não simulam homologação externa de login ou push.
- As cinco verificações Firestore do emulador registradas em 01/12 não foram repetidas: as regras não foram alteradas nesta etapa.

Evidência resumida: [arquivo JSON no site](https://github.com/emersongabriel29-pixel/radar-promo-blog/blob/main/docs/evidence/continuity-2026-12-02.json).

## 7. Implantação pendente e recuperação

Ação preparada para aprovação: substituir somente a função Supabase `radar-offers-feed` pela versão candidata em `supabase/functions/radar-offers-feed/`, mantendo `verify_jwt=false` já existente, o isolamento, os critérios de preço e as unidades em centavos. Não envolve migração, alteração de chave, execução de worker ou envio de mensagem.

A revisão automática rejeitou essa implantação por risco de substituir endpoint de produção sem autorização explícita para essa ação exata. Não se contornou a rejeição por outro endpoint ou mecanismo. A aprovação deve mencionar a implantação do feed v4, não ser confundida com autorização para publicar mensagens reais.

Após autorização: confirmar que a função ainda corresponde à v3 salva, implantar o candidato, consultar a nova versão, comparar seus arquivos e testar GET legado, store, catalog e entrada inválida. Se surgir regressão, restaurar os arquivos integrais do snapshot v3 como nova implantação; não alterar dados.

Rollback do site: reverter este commit, sem migração de banco. A reversão da correção monetária reintroduziria o problema de preços multiplicados por 100. Preservar arquivos privados de VAPID/estado e não versioná-los.
