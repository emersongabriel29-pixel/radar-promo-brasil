# Integração do ZIP no APK — Radar Promo Ofertas

Atualizado em01/12/2026. Integração implementada e testada; pacote de teste0.4.0+6 assinado com a identidade original. Não representa homologação integral das25auditorias.

## Entrega e origem

- Fonte inicial:1333f1869dca736b9e6d05eafac38d488c806f73 na fix/android-consolidation-20261126, PR221.
- Fonte compilada:bd9421b8b32697cd6d1aa0ef4ad156f6e9558078, no mesmo repositório radar-promo-brasil.
- ZIP recebido:radar-promo-ofertas-apk.zip, SHA256a97e6bcf13665e9a00718450826dbc769100b110e88af7f66af06e70e30c8a49.
- [Build e testes aprovados](https://github.com/emersongabriel29-pixel/radar-promo-brasil/actions/runs/46655709975).
- [APK0.4.0 de teste](https://github.com/emersongabriel29-pixel/radar-promo-ofertas-apk/releases/download/v0.4.0-teste/Radar_Promo_Ofertas_0.4.0_arm64_teste.apk).
- [Release de distribuição](https://github.com/emersongabriel29-pixel/radar-promo-ofertas-apk/releases/tag/v0.4.0-teste).
- [Checksums](https://github.com/emersongabriel29-pixel/radar-promo-ofertas-apk/releases/download/v0.4.0-teste/SHA256SUMS).

O repositório radar-promo-ofertas-apk distribui o binário. Atualizações do código continuam no Flutter do radar-promo-brasil; não existe sincronização automática bidirecional ou migração do fonte para o repositório de distribuição.

## Resultado funcional e impacto

| Área | Integração e preservação |
| --- | --- |
| Identidade | Tema azul coerente com o sistema, temas claro/escuro e tokens centralizados. Ícone Android anterior preservado. |
| Feed/cards | Cabeçalho compacto; atalhos de produtos/lojas expansíveis; preço/economia/valor anterior legíveis; ação de alerta e cópia de cupom; tempo relativo de publicação. Sem votos/popularidade fictícios. |
| Categorias | Todas as categorias reais mantidas. Excluídos do merge os bloqueios de categoria e Games sintetizado do ZIP. |
| Alertas | Criação rápida por produto/preço/loja; correspondências nas ofertas carregadas; atualização ao retornar ao feed/favoritos. Locais, sem promessa de push com app encerrado. |
| Persistência | Chaves anteriores mantidas. Nenhuma busca descartada por limite de50. Favoritos e cupons não decodificáveis preservados. |
| Cupons | Códigos pessoais locais, cópia/remoção explícita, validade não verificada identificada. Capitalização digitada preservada; sem reescrita de códigos antigos. |
| Marketplaces | Diretório informativo, sem declarar conexão/configuração/homologação das contas. Não coleta credenciais nem executa endpoints administrativos. |
| Android | PendingIntent das notificações abre o app; queries HTTPS/CustomTabs. Split somenteARM64; versionCode alinhado ao pubspec para permitir atualizações futuras. |
| Backend | Supabase e feed existentes preservados, sem alteração de endpoint, tabela, RLS, função, usuário, credencial, fila ou automação. |

O ZIP também continha portal React/Firebase. Seus arquivos raiz, package.json, autenticação e banco não substituíram o projeto original. Nenhuma dependência foi acrescentada. R8/ProGuard adicional do ZIP não foi ativado sem homologação release. O script verify_release_apk.py foi preservado como ferramenta, sem alegar execução de sua verificação de produção.

Antes de editar, arquivos envolvidos foram comparados com os blobs da árvore GitHub; snapshot leve de32KB preservou os arquivos anteriores, além do histórico remoto1333f186. Dependências, pin de certificado e lógica de release foram mantidos. Alterações dependem de telas existentes, preferências locais, componentes de cards e ponte nativa; não exigem migração de dados ou backend. Não houve force push, remoção de arquivo existente, mudança de identificador, credencial ou assinatura.

## Validação executada

| Verificação | Resultado e limite |
| --- | --- |
| flutter pub get --enforce-lockfile | Aprovado no código compilado, sem alteração do lockfile. |
| flutter analyze | Sem problemas encontrados. |
| flutter test --dart-define=CAPTURE_AUDIT=true |107aprovados;99anteriores mantidos e8novos. |
| Persistência nova |55buscas anteriores/favoritos preservados; cupom mantém caixa e persiste após recriar tela; registro não decodificável preservado. |
| Interface | Cards a320dp/200%, navegação em320/640/1024 e temas claro/escuro. Guidelines de contraste/alvos/rótulos nas áreas renderizadas. Não equivale a TalkBack em aparelho. |
| Recursos Android | aapt2 aprovado. Kotlin e manifesto compilados no build real. |
| Guard release | Rejeitou ausência de credencial, certificado diferente e chave inacessível; grafo de tarefas conferido. Nenhuma proteção desativada. |
| Backend build/test |215arquivos JS verificados,259testes aprovados. |
| Backend e2e |3aprovados no GitHub Actions; ambiente local sem binário Playwright foi registrado como bloqueado, sem alegar aprovação local. |
| npm audit --audit-level=moderate |0vulnerabilidades no backend existente. Não é auditoria completa de segurança Android ou de contas externas. |
| Assinatura/integridade | apksigner verify aprovado, um signatário com certificado original; ZIP íntegro; libs nativas alinhadas em16KB. |
| Instalação/atualização em Android |Não executadas: aparelho/emulador autorizado indisponível nesta sessão. |

Reprovadas iniciais foram corrigidas antes de entregar:7avisos do analyzer; mensagem de feed vazio deslocada por atalhos; teste que tocava filtro fora da viewport; teste de alerta sob navegação inferior; e versionCode2006 automático do split. A versão2006 não foi publicada. force-version-code-ignoring-abi=true e um gate do manifesto corrigiram para6. Nenhum teste/regra foi removido para obter aprovação. O candidato com atalhos ocupando a primeira viewport foi revisado antes da entrega.

## APK verificado

| Campo | Valor real |
| --- | --- |
| Aplicativo | Radar Promo Ofertas |
| Versão/code |0.4.0 /6 |
| Identificador |br.com.radarpromo.radar_promo_ofertas |
| Arquitetura |arm64-v8a, sem diretórios de outras ABIs |
| Android mínimo/target |API24 (Android7) /API36 |
| Build |debug de teste; debuggable=true, testOnly=false |
| Assinatura |Identidade original preservada e verificada localmente; nenhuma chave privada enviada ao CI/repositório |
| Tamanho |83,037,002bytes |
| SHA256 |d495985881b152641a183025084ad1289523b37ffb7eede59a4a8f1c67dd2fdb |
| CertificadoSHA256 |c5f6176299c7cf0775050e36c84c1ac54e605a22b3d1c687f1ef541729fcd5a4 |
| Rede clara |usesCleartextTraffic=false |

Permissões verificadas:INTERNET, POST_NOTIFICATIONS e permissão interna DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION do próprio pacote. AAB/release definitivo não gerados nesta integração de teste. A proteção de assinatura de produção permanece ativa, e o workflow voltou a validação sem APK automático.

Instale como atualização sobre versão assinada com a mesma chave. Evite desinstalar para não apagar dados locais. O teste de atualização em aparelho continua pendente, apesar da identidade/versão compatíveis verificadas no binário.

## Evidências visuais

Capturas de widgets reais com fixtures rotuladas; não são aparelho, ofertas reais ou mockups. Dados TESTE20/Produto de teste visual não alimentam o feed de produção.18renders em claro/escuro foram produzidos. Imagens selecionadas abaixo ficam versionadas no GitHub; o relatório textual é espelhado no diretório privado dos dois Hatchables.

- [Antes de agrupar atalhos](./evidence/android-zip-before-dark-feed.png).
- [Depois — tema escuro](./evidence/android-zip-after-dark-feed.png).
- [Depois — tema claro](./evidence/android-zip-after-light-feed.png).
- Evidência JSON:[metadados do APK](./evidence/apk-integration-0.4.0-20261201.json).

## GitHub, Hatchable e Supabase

Main inicial1adc8791; durante a tarefa avançou para43faf0adc42e3f2ab05bf8018ff3b95863a23228, apenas com3arquivos documentais do site público. Essas diferenças foram comparadas e reconciliadas na dev com segundo parent, preservando ambas as tarefas. Main avançou novamente para4fe2b8a25c60848e5e1b209dab690adc0b45ae12 com4arquivos documentais do site; reconciliados sem alterar código Android/backend. Essas25áreas do site não são as25auditorias do APK. PR221 permaneceu aberto, sem merge do app na main. Somente o repositório de distribuição recebe o APK.

Hatchable principal v674 e auxiliar v3 reconfirmados; nenhum deploy. GET público /api/offers no principal ainda retornou429usage_limit (2,1h/2,0h). Não foi presumida recuperação por mudança de mês, contratado plano ou contornado limite. Supabase do app permanece runnmpzkomcdawwzuift, pela URL inalterada no cliente; nenhuma tabela/RLS/dado foi alterado. Backups de banco não foram revalidados nesta tarefa de integração; não se declara preservação integral de produção com base apenas em testes locais.

GitHub dev é fonte de verdade do Flutter. Relatório novo espelhado em lib/documentation/ nos dois projetos, com índices atualizados por patches que preservam divergências válidas. Sem sincronização bidirecional automática, nem substituição do backend por código Android.

## Arquivos alterados/adicionados

- `.github/workflows/build-radar-ofertas-apk.yml` — alterado.
- `docs/ANDROID-INTEGRACAO-ZIP-2026-12-01.md` — adicionado.
- `docs/CONTROLE-DE-MUDANCAS.md` — alterado.
- `docs/INDICE.md` — alterado.
- `docs/SITE-PUBLICO-2026-12-01.md` — adicionado.
- `mobile/radar_promo_ofertas/.gitignore` — alterado.
- `mobile/radar_promo_ofertas/android/app/src/main/AndroidManifest.xml` — alterado.
- `mobile/radar_promo_ofertas/android/app/src/main/kotlin/br/com/radarpromo/radar_promo_ofertas/MainActivity.kt` — alterado.
- `mobile/radar_promo_ofertas/android/gradle.properties` — alterado.
- `mobile/radar_promo_ofertas/lib/data/marketplace_catalog.dart` — adicionado.
- `mobile/radar_promo_ofertas/lib/design/radar_theme.dart` — alterado.
- `mobile/radar_promo_ofertas/lib/main.dart` — alterado.
- `mobile/radar_promo_ofertas/lib/screens/integrations_screen.dart` — adicionado.
- `mobile/radar_promo_ofertas/lib/screens/preferences.dart` — alterado.
- `mobile/radar_promo_ofertas/lib/screens/stores_coupons.dart` — alterado.
- `mobile/radar_promo_ofertas/lib/services/local_price_matches.dart` — alterado.
- `mobile/radar_promo_ofertas/lib/services/price_alerts.dart` — alterado.
- `mobile/radar_promo_ofertas/pubspec.yaml` — alterado.
- `mobile/radar_promo_ofertas/scripts/verify_release_apk.py` — adicionado.
- `mobile/radar_promo_ofertas/test/integrations_and_store_alerts_test.dart` — adicionado.
- `docs/evidence/apk-integration-0.4.0-20261201.json` — adicionado.
- `docs/evidence/android-zip-before-dark-feed.png` — adicionado.
- `docs/evidence/android-zip-after-dark-feed.png` — adicionado.
- `docs/evidence/android-zip-after-light-feed.png` — adicionado.

- `docs/AUDITORIA-SITE-2026-12-01.md` — adicionado pela reconciliação documental da main.

Nenhum arquivo existente removido. Dependências e pubspec.lock inalterados. A lista inclui reconciliação documental da main.

## Limites e recuperação

Versão de teste. Faltam instalação/atualização real, TalkBack, desempenho/bateria em aparelho, autenticação/comunidade ponta a ponta, push com app encerrado e resolução das dependências operacionais do backend. Diretório de marketplaces não altera a classificação de validação das integrações. A matriz anterior das25auditorias não é convertida em concluída por esta integração.

Rollback: reverter seletivamente os commits da integração na branch, preservando a reconciliação documental da main; para pacote anterior, a release0.3.2 foi mantida. Não desinstalar para fazer downgrade sem planejar preservação de dados. Não há migração/credencial para restaurar. O ponto de restauração do código continua no1333f186 e no histórico completo.

## Publicação e download

Workflow de distribuição46657132437/job142676505427 aprovado. APK restaurado byte a byte e assinatura novamente verificada antes da release. Download público executado por curl sem autenticação e SHA256/tamanho comparados ao arquivo original: aprovados. Releasev0.4.0-teste publicada preservando0.3.2. [Workflow de publicação](https://github.com/emersongabriel29-pixel/radar-promo-ofertas-apk/actions/runs/46657132437). Nenhum APK pesado ou chave privada foi incluído no histórico Git.
