# Fidelidade visual ao ZIP — 02/12/2026

Correção solicitada pelo usuário: APK0.4.0 integrou funções, mas manteve composição Flutter diferente do material enviado. A referência visual agora é src/App.tsx, src/screens/*, src/components/OfferCard.tsx, BrandMarks.tsx, index.css e capturas image_f86b84ab/12239dfd/0ae43e60/cb3323d5 do ZIP. SHA256 de origem a97e6bcf13665e9a00718450826dbc769100b110e88af7f66af06e70e30c8a49.

Baseline de restauração:5c90700a8bda7b2ca93e0873e6cfb5c620c88dce, branch fix/android-consolidation-20261126, PR221. Main consultada0818ad940ab8769d5abb74610711a737624c79f0. Hatchables674/3 reconfirmados. GitHub é fonte Flutter; não há fonte Android implantada no Hatchable. Backend não é alterado nem presumido sincronizado.

Impacto: composição do feed, cards, detalhes, header, navegação, tema/tipografia e componentes de formulário. Mantidos serviços/API, modelos, links/SubIDs, dados locais, autenticação existente, todas as rotas/ações e assinatura/identificador. Nenhum banco, credencial, worker ou integração substituído. Não portar Firebase apenas para imitar a aparência do login; interface deve refletir autenticação realmente disponível. Favoritos/alertas/conta continuam acessíveis.

Mudanças: header Radar Promo em uma linha com símbolo do arquivo; busca+alertas; sugestões horizontais sem falsa alegação de popularidade; lojas em ícones; filtros Destaques/Recentes/Descontos/Cupons; categorias reais sem exclusão; cards92x96 com desconto na imagem, metadata, preço/valor anterior alinhados, cupom separado com borda tracejada e footer Ver detalhes/Ir para loja; painel de detalhes; navegação64dp; fontes Manrope, Plus Jakarta Sans e DM Mono incluídas com licenças OFL. SVGs fornecidos preservados e rasterizados para runtime sem dependência nova. Valores opcionais só com dados reais. Alvos Android48dp podem ampliar controles de44/40/32px da referência quando necessário.

Versão0.4.1+7 reservado ao próximo pacote. Não gerar APK antes de testar/renderizar e comparar com a referência. Nenhum teste existente foi removido. Novos testes devem cobrir composição, ordem preço/cupom, links preservados e ação direta sem cliques duplicados. Riscos: overflow em fonte200%, contraste, custo/posição dos controles. Validação via Actions porque Flutter local não será iniciado após a rejeição anterior de bootstrap; sem contornar a restrição.

Status: implementação em validação, sem APK novo. Capturas do ZIP são referência, renders Flutter serão identificados como widgets com fixtures, nunca aparelho. Não declarar fidelidade validada enquanto não comparar renders.

Rollback: reverter seletivamente commits desta correção sobre5c90700a; sem migração ou alteração de segredo para restaurar. Documentação nova será espelhada em lib/documentation/ nos dois Hatchables, preservando índices exclusivos e sem deploy.

Primeiro CI1feb8b3: analyze sem problemas;100testes passaram e8falharam. Corrigidos fillColor explícito do campo, alvos48dp do favorito/título e seletores de navegação para diferenciar a aba Cupons do novo filtro Cupons. Mantidas asserções de acessibilidade, navegação e cupons; nenhuma regra/teste retirado. Perfil reorganizado nos grupos Conta, Sua atividade, Explorar e Configurações, preservando informações completas em seção acessível.

Segundo CIc2a7c739: analyze aprovado e106testes aprovados;2renders barrados por contraste de sugestões/categoria. Confirmado Manrope variável com eixo padrão200: geradas instâncias estáticas400/600/700/800 a partir da mesma fonte OFL para obter os pesos reais do design, sem depender de síntese/fallback. Foregrounds dos chips definidos explicitamente. Menu de conta convertido para bottom sheet preservando todas as rotas.

Terceira rodadaacfb02a: análise/testes aprovados, renders após guard em processamento. Fechada a composição de Buscas/Alertas com campo em pílula e botão circular azul, cupons vazios em painel e categorias14dp; adicionada captura do menu de conta. Comparação e fonte dos renders registram fontes reais, sem metadado Roboto antigo. Nenhum APK ainda gerado.

Rodada f3ed2972: fontes corrigidas em todos os tokens; análise,109 testes Flutter e Gradle aprovados. Renders reais de widgets (fixtures) gerados nos dois temas. Comparação visual do feed, perfil e buscas confirmou composição da referência. O texto da contagem foi reforçado para contraste.

Reconciliação controlada com main0818ad94: documentos preservados; conflito add/add do feed resolvido usando o candidato já desenvolvido na main como fonte do backend. A implementação anterior165linhas foi conferida e é byte a byte idêntica ao snapshot v3 da main (blob c7aec212cde9bf0266c0e73f422685ddd4fb47e2). Nenhuma implantação do candidato v4 executada. Lockfile adota ws8.23.1 já corrigido na main; revalidação local em curso.

Compatibilidade de preços: inspeção do contrato confirmou feed legado em centavos. OffersApi agora converte na fronteira de rede, aceita BRL_CENTS e BRL explícitos sem divisão dupla, rejeita unidades/moedas desconhecidas e mantém JSON de favoritos/modelo em reais sem regravar registros existentes. Novos testes de unidades e rastreamento adicionados. Favoritos antigos não são reinterpretados de forma ambígua.
