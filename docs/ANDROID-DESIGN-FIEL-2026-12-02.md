# Radar Promo Ofertas — correção do design enviado — 02/12/2026

## Resultado e limite da entrega

Aplicada ao Flutter existente a composição visual do material recebido, sem substituir o projeto por React/Firebase. APK de teste **0.4.1+7**, ARM64, assinado com a identidade anterior. Não equivale à aprovação integral das 25 auditorias ou a uma versão de produção homologada em aparelho.

A causa da divergência do APK0.4.0 foi a integração das funções do ZIP sobre a composição Flutter anterior, em vez de portar a composição de `src/App.tsx`, `FeedScreen.tsx`, `OfferCard.tsx`, `BrandMarks.tsx`, demais telas e CSS. Agora esses arquivos e as capturas fornecidas são a referência visual.

## Origem, impacto e preservação

- Repositório fonte: `emersongabriel29-pixel/radar-promo-brasil`.
- Branch: `fix/android-consolidation-20261126`; PR #221.
- Baseline: `5c90700a8bda7b2ca93e0873e6cfb5c620c88dce`.
- Commit compilado: `d4fb9576356d8eff85a4306f71d37fc1c7b54d2f`.
- ZIP de origem: `radar-promo-ofertas-apk(1).zip`, SHA256 `a97e6bcf13665e9a00718450826dbc769100b110e88af7f66af06e70e30c8a49`.
- Main reconciliada: `0818ad940ab8769d5abb74610711a737624c79f0`. PR sem conflito após reconciliação, sem merge para main ou deploy.
- Distribuição continua exclusivamente no `radar-promo-ofertas-apk`; fonte e integrações continuam no repositório original.

Antes de editar, comparados código, referência, dependências e consequências sobre navegação, API, persistência, contraste e responsividade. As mudanças concentram-se na composição, tema, componentes e conversão de preços na fronteira da API. Sem migração, exclusão de registros, troca de segredo, identificador, assinatura ou backend implantado. Nenhum envio/publicação de oferta ou mensagem real.

Serviços, modelos persistidos, rotas e ações existentes foram preservados. Links de afiliado/SubIDs são passados byte a byte; teste cobre `%2F`, query e abertura direta. Favoritos, mais de cinquenta buscas, alertas locais, cupons pessoais, sessão externa e comunidade continuam acessíveis. Não se presume sincronização com a conta ou push em segundo plano. Não é possível comprovar integralmente todos os dados reais ou integrações apenas com testes locais.

## Composição aplicada

| Área | Alteração concreta |
|---|---|
| Cabeçalho | Símbolo de radar fornecido e marca em uma linha; tema, atualizar e conta |
| Conta | Menu em bottom sheet, mantendo rotas existentes e autenticação disponível |
| Feed | Busca+alerta, sugestões horizontais, lojas com logos, quatro filtros, categorias e contagem |
| Cards | Imagem92x96, desconto sobre imagem, origem/data, favorito/alerta, preços e economia; faixa tracejada de cupom; rodapé detalhes/loja |
| Detalhes | Painel único, imagem220, preço mono, cupom tracejado, ações preservadas e CTA inferior fixo |
| Categorias | Badges quadrados arredondados, listas e catálogo real preservados |
| Cupons | Título compacto, busca, filtro, painel/lojas e cupons pessoais existentes |
| Favoritos | Aviso de conta, busca independente, cards e armazenamento anterior |
| Perfil | Grupos Conta, Sua atividade, Explorar e Configurações; informações completas acessíveis |
| Buscas/alertas | Campo em pílula, botão azul circular de adicionar e cartões persistentes |
| Tema | Fundos/superfícies, raios, contraste e navegação64dp alinhados ao ZIP |
| Tipografia | Manrope, Plus Jakarta Sans e DM Mono reais, incluídas com licenças OFL |

Diferenças deliberadas: alvos Android48dp ampliam alguns controles32/40/44px do portal; avisos de catálogo parcial, autenticação externa e limites de alertas refletem o sistema real. Não se copiou um estado de login Firebase inexistente ou uma promessa de sincronização não implementada. Informações de ofertas só aparecem quando fornecidas. A ordenação inicial existente foi preservada.

## Arquivos

Principais alterações em `mobile/radar_promo_ofertas/`: `lib/main.dart`, `lib/design/radar_theme.dart`, novo `lib/design/reference_components.dart`, `lib/offer_image.dart`, `lib/screens/preferences.dart`, `lib/screens/stores_coupons.dart`, `lib/services/api.dart`, `pubspec.yaml`, testes de feed/navegação/regressão/API/evidência e novo `test/reference_design_test.dart`. Adicionados assets de referência PNG/SVG e fontes com licenças em `assets/`. Nenhuma dependência Flutter nova, nenhum teste/arquivo funcional excluído.

O lockfile Node adota a atualização de `ws8.23.1` já existente na main. Na reconciliação, o conflito add/add do feed foi resolvido mantendo a implementação candidata da main como fonte do backend. A implementação anterior foi comprovada idêntica ao snapshot `docs/snapshots/radar-offers-feed-v3/index.ts` (blob `c7aec212cde9bf0266c0e73f422685ddd4fb47e2`). O candidato v4 não foi implantado. Testes antigos de catálogo foram adaptados ao handler extraído mantendo todas as asserções; sete testes PostgreSQL do contrato atual também passaram.

Preços: o contrato legado Supabase fornece centavos. `OffersApi` converte uma vez na entrada, aceita `BRL_CENTS`/`BRL` explícitos e rejeita unidades/moedas desconhecidas. JSON de favoritos/modelos permanece em reais, sem reinterpretação ambígua ou regravação dos registros anteriores. Nenhuma modificação no banco ou no endpoint foi necessária.

## Validação efetivamente executada

- `flutter pub get --enforce-lockfile`, `flutter analyze`: aprovados, zero problemas.
- `flutter test --dart-define=CAPTURE_AUDIT=true`: **113 aprovados**.
- Testes incluem navegação/voltar, categorias, favoritos/buscas/alertas, persistência, cupons, links/SubIDs, concorrência, preços, erros429, temas, fonte200%, contraste/semântica/alvos Android.
- Recursos Android aapt2, tarefas Gradle e proteção de assinatura: aprovados. Guard rejeitou credencial ausente, certificado diferente e chave ilegível; nenhuma proteção removida.
- `npm run build`:215 arquivos JavaScript verificados. `npm test`: **266 aprovados**. `npm run test:e2e`: **3 aprovados** no CI. `npm audit --audit-level=moderate`: **zero vulnerabilidades conhecidas**.
- CI Flutter validado antes da compilação: https://github.com/emersongabriel29-pixel/radar-promo-brasil/actions/runs/46854768500 . CI backend: https://github.com/emersongabriel29-pixel/radar-promo-brasil/actions/runs/46854777456 .
- Build solicitado: https://github.com/emersongabriel29-pixel/radar-promo-brasil/actions/runs/46855539523 . Resultado: aprovado, incluindo113 testes e geração do pacote solicitado.
- Capturadas20 imagens (dez rotas por tema). São renders dos widgets reais com dados de teste identificados, não capturas de aparelho nem ofertas de produção. Fontes e imagens locais carregadas antes do registro; comparação visual com o material enviado realizada. Amostras permanentes em `docs/evidence/reference-design-2026-12-02/`.

Falhas encontradas e corrigidas nesta tarefa: controles abaixo48dp; seletores ambíguos de Cupons; fundo explícito do campo; eixos variáveis de fonte; substituições TextStyle que perdiam fontFamily; contraste da contagem e chips; captura antes da decodificação de assets; harness de testes incompatível com extração do handler na main. Nenhuma asserção de acessibilidade ou teste foi retirada para obter aprovação. As execuções reprovadas permanecem no histórico.

No executor local, e2e inicialmente bloqueado por Chromium ausente e download indisponível; o CI conseguiu instalar e executar os três testes. Flutter local não foi iniciado após a rejeição de bootstrap registrada, sem contornar essa restrição.

Leitura pública do endpoint efetivamente usado pelo app: HTTP200, zero ofertas elegíveis; catálogo HTTP200,13categorias e3lojas, sem outra página. Isso valida conectividade e formato observado, não disponibilidade de ofertas ou operação de afiliados.

## APK e download

- Nome: Radar Promo Ofertas; versão0.4.1; versionCode7.
- Android ID: `br.com.radarpromo.radar_promo_ofertas`.
- Tipo: build **debug de teste**, reassinado localmente com a chave original; não apresentado como release de produção.
- Certificado SHA256: `c5f6176299c7cf0775050e36c84c1ac54e605a22b3d1c687f1ef541729fcd5a4`.
- Android mínimo24 (Android7); target36; somenteARM64.
- Tamanho: 83498280 bytes. SHA256: `c9c97e3f0863c9f9c0a604adb4007b5b6c50045d7fcbf58dfbc90894dabc6e78`.
- Integridade ZIP, assinatura única, pacote, versão, API24/36, cleartext desativado, testOnly=false e alinhamento16KB das bibliotecas nativas: verificados no APK assinado.
- [Download direto](https://github.com/emersongabriel29-pixel/radar-promo-ofertas-apk/releases/download/v0.4.1-teste/Radar_Promo_Ofertas_0.4.1_arm64_teste.apk).
- [Release e checksum](https://github.com/emersongabriel29-pixel/radar-promo-ofertas-apk/releases/tag/v0.4.1-teste).
- Publicação/download sem login: https://github.com/emersongabriel29-pixel/radar-promo-ofertas-apk/actions/runs/46856834693. Resultado: aprovado; download público sem autenticação com tamanho e SHA256 idênticos.

O APK assinado foi transferido por reconstrução byte a byte de entradas públicas do artefato de build com deltas verificados por SHA256; nenhuma chave privada/senha foi enviada ao GitHub. Releases anteriores mantidas. Gatilhos pontuais retirados após a entrega; auditorias permanecem sem geração automática de APK. Nenhum AAB de produção gerado.

Para atualizar, baixe o arquivo e aceite a instalação sobre a versão existente; não desinstale para preservar dados locais. A mesma assinatura e código maior foram verificados, mas instalação/atualização efetiva em aparelho ainda não foi executada neste ambiente. Se o Android recusar, registrar a mensagem em vez de apagar dados.

## Hatchable, segurança e pendências

Hatchable principal674 e auxiliar3 reconfirmados, sem deploy. Documento espelhado em `lib/documentation/ANDROID-DESIGN-FIEL-2026-12-02.md`, com hash comparado; índices recebem apenas referência nova, mantendo conteúdo exclusivo. Outras divergências anteriores permanecem registradas. Não existe sincronização bidirecional automática comprovada.

Supabase e registros não alterados. Candidato v4 segue não implantado. Credenciais de integração não foram expostas, substituídas ou validadas por operações reais. Quotas Hatchable e dependências de autenticação externa não são resolvidas por esta mudança visual.

Pendentes: instalação/atualização e preservação real de dados em aparelho, TalkBack, desempenho/bateria/memória, login/comunidade reais, push com app encerrado, validação de todas as integrações e conclusão integral das25auditorias. Não declarar100% ou produção pronta. Rollback visual: reverter seletivamente os commits desta correção sobre o baseline, mantendo a reconciliação válida da main e sem alterar banco/segredos.
