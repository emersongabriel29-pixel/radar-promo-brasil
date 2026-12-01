# Integração do ZIP no Android — 01/12/2026

## Origem, impacto e preservação

Pedido: integrar radar-promo-ofertas-apk.zip ao aplicativo existente. Baseline GitHub dev 1333f1869dca736b9e6d05eafac38d488c806f73, main 1adc8791bd488c4f20a561ee9f10a852b6b257f3; PR221. Arquivos envolvidos comparados byte a byte por SHA Git com a árvore remota; cópia leve dos arquivos anteriores preservada antes da edição. Hatchable principal v674 e auxiliar v3 reconfirmados; não há fonte Flutter implantada nesses ambientes. GitHub dev é fonte de verdade do Android; backend remoto e Supabase permanecem suas fontes existentes. Não há sincronização bidirecional automática.

O ZIP mistura portal React/Firebase e Flutter. Integração seletiva: somente mudanças Flutter compatíveis; root/backend/package.json/Firebase e workflows substitutos não importados. Sem migração, troca de banco, dependência nova, credencial ou identificador/assinatura. Reverter apenas os commits desta integração sobre a branch original; não restaurar banco nem apagar dados locais.

## Mudanças

- Identidade azul, layout mais compacto, categorias com ícones; todas as categorias reais preservadas. Removida exclusão de categorias do ZIP e categoria Games sintetizada.
- Sugestões de busca rotuladas como sugestões, sem popularidade inventada. Diretório informativo de marketplaces sem alegar conexão ou API homologada e sem enviar credenciais.
- Alertas rápidos locais por produto/preço/loja, destaques de correspondência, preço validado sem aceitar negativos ou texto arbitrário. Persistência anterior mantida e nenhuma busca descartada por limite de50.
- Cupons pessoais locais, cópia, remoção explícita e identificação de validade não verificada. Dados não decodificáveis preservados. Sem cupons fictícios no feed.
- Cards: ação de alerta/cópia, tempo relativo de publicação e preço anterior com contraste/tamanho preservados.
- Android: PendingIntent das notificações abre o app; queries HTTPS/CustomTabs. Não implementa push com app encerrado.
- Fonte0.4.0+6; script de verificação de APK do ZIP incluído como ferramenta, sem afirmar execução. Gradle release e pin de assinatura anteriores preservados; R8 adicional do ZIP não ativado sem homologação.
- Workflow deriva versão do pubspec. Os99testes anteriores foram mantidos e novos testes de loja/alerta/parse/interface adicionados.

## Validação

Aguardando análise/testes reais no GitHub Actions. Não há Flutter local autorizado; não haverá tentativa de contornar esse bloqueio. Build solicitado será de teste enquanto faltarem homologação em aparelho, integração conta/comunidade e25auditorias completas. Nenhuma oferta/mensagem real será enviada. Sem deploy web.

## Arquivos

mobile/radar_promo_ofertas: lib/main.dart, lib/design/radar_theme.dart, lib/data/marketplace_catalog.dart, lib/screens/{preferences,stores_coupons,integrations_screen}.dart, lib/services/{local_price_matches,price_alerts}.dart, AndroidManifest.xml, MainActivity.kt, pubspec.yaml, .gitignore, scripts/verify_release_apk.py e test/integrations_and_store_alerts_test.dart; workflow Android e documentação. Nenhum arquivo existente removido.

Primeira análise CI46651360477 identificou7avisos (const, comparação nula redundante e blocos if); corrigidos sem desabilitar regras. Testes Flutter não executados nessa tentativa. Backend: build aprovado e npm audit0vulnerabilidades; e2e inicialmente bloqueado por navegador ausente, repetição com Chromium instalado em andamento.

Segunda tentativa2823293: analyze aprovado;105testes aprovados e2falhas. Mensagem de feed vazio deslocada pelas novas seções (corrigido exibindo sugestões somente com ofertas); teste do filtro horizontal buscava chip ainda não construído (filtros convertidos para Wrap acessível e teste com ensureVisible). Contraste das lojas ajustado antes da próxima verificação. Preservação de55buscas/favoritos e cupons não decodificáveis já passou nos testes novos.

## Compilação pontual solicitada

Após análise/testes/recursos/guard Gradle passarem no mesmo job, um único commit identificado habilita APK0.4.0+6 de teste arm64. Não usa a opção audits_validated nem altera o guard de produção. Assinatura original será aplicada localmente e conferida antes da entrega; credenciais não são enviadas ao CI. Nenhuma alegação de25auditorias homologadas, instalação ou produção. Gatilho será removido após entrega. split-per-abi com target único evita diretórios auxiliares de outras arquiteturas.

Terceira tentativa71e68bd:106testes aprovados;1falha no teste novo do diretório (clique fora da viewport). Simplificado o card informativo, removendo detalhes técnicos sem utilidade para o comprador; teste faz rolagem real e aguarda estabilização antes do toque. Nenhum teste/regra removido e nenhum APK gerado nas tentativas reprovadas.

## Verificação em andamento da compilação final solicitada

Código integrado da725727879185fdc3a5e7dcc33498a34ea2ec2d: pub get, analyze e suíte Flutter aprovados no run46652486116; CI backend46652497593 aprovado. O job Android segue nas verificações Gradle e depois no build pontual. O gatilho pontual já foi removido da branch após o job ter obtido seu snapshot; este commit de limpeza não autoriza outro APK. Atualizações de resultado e links serão registradas após validação do binário.

Hatchable reconfirmado v674/v3 sem deploy. GET público /api/offers no principal retornou429usage_limit em01/12 (2,1h/2,0h do plano); não foi presumida recuperação automática por mudança de mês. Limitação externa não foi ocultada nem alterado o plano. Backend, Supabase e dados não foram modificados.

Durante a execução, main avançou para43faf0adc42e3f2ab05bf8018ff3b95863a23228 com documentação exclusiva do site público. Comparação confirmou somente3arquivos de documentação; reconciliados na dev preservando texto das duas tarefas e registrando main como segundo parent, sem merge de backend ou arquivos Android divergentes.

## Revisão visual do candidato

18renders reais de widgets da725727 (artefato15490426897, SHA2563085b8d784955d626ca41f6264c8b02a917e4405f227ad8a473a5b346a985eb8) inspecionados; não são aparelho. Tema escuro/claro legíveis, mas atalhos novos empurravam preço para baixo da primeira viewport. Agrupados em seção expansível para priorizar ofertas, mantendo acesso a todos os atalhos. Correspondências de alerta também são atualizadas ao retornar ao feed/favoritos. Correção nesta validação final requer recompilar o candidato solicitado; o candidato anterior não será assinado nem entregue.

Revalidação ecd4794:106testes aprovados e1falha do teste novo de alerta, pois seu viewport padrão800x600 colocava o alvo sob a barra inferior. Teste ajustado para viewport móvel360x900 com rolagem real e hitTestable; asserções de persistência mantidas integralmente. Nenhum APK dessa tentativa reprovada foi compilado.

Código final da integração: c8b32dfec3a639320a7240cdcd3ead69d6c979c2. Pub get/analyze/test aprovados no run46653871289; recurso/Gradle/build em andamento no snapshot desse commit. Gatilho pontual removido novamente após obtenção do snapshot, mantendo auditorias sem APK automático.

## Correção de versionCode na validação binária

Candidato c8b32df compilou e passou107testes/recursos/Gradle; análise do APK detectou versionCode2006, incremento automático do split arm64 do Flutter. Não publicado. A assinatura original estava correta. Para não bloquear futuras atualizações universais com code7, android/gradle.properties passa force-version-code-ignoring-abi=true (opção documentada no próprio template existente). Novo build exige manifesto0.4.0/code6 antes de disponibilizar artefato. Mesma fonte Flutter e assinatura, sem mudanças de dados/backend. Reverter somente esta propriedade restaura a política anterior; nenhum pacote code2006 foi distribuído.

Conferência de preservação dos novos cupons pessoais: removida conversão automática para maiúsculas recebida no ZIP. O código informado pelo usuário mantém capitalização exata, importante para cupons sensíveis a caixa. Teste de reinício/persistência agora exige o texto original digitado; nenhum cupom existente é reescrito.

Snapshot definitivo solicitado: bd9421b8b32697cd6d1aa0ef4ad156f6e9558078, run46655709975. Mantém capitalização de cupons pessoais e versionCode alinhado ao pubspec. Gatilho pontual removido da branch após o job ter obtido esse snapshot; builds de auditoria comuns voltam a somente validar. Resultados binários finais aguardam conclusão desse job.
