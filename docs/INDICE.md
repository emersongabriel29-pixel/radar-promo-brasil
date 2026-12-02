# Documentação oficial — Radar Promo Brasil

Correção de fidelidade ao design enviado (02/12): [referência, impacto e validação](./ANDROID-DESIGN-FIEL-2026-12-02.md). Design aplicado e APK0.4.1+7 de teste publicado;113Flutter/266Node/3e2e e download sem login aprovados. Instalação em aparelho pendente.

Integração Android do ZIP em01/12/2026: APK0.4.0/code6 de teste publicado,107testes Flutter aprovados e download público/checksum verificados; melhorias de alertas, cupons e interface. [Impacto, testes e entrega](./ANDROID-INTEGRACAO-ZIP-2026-12-01.md).

Estado vigente da auditoria Android: [matriz das 25 auditorias, testes e bloqueios](./ANDROID-25-EXECUCAO-INTEGRAL.md), PR #221, código validado em `4e4c957ca568b503c5ffde3e763883721bfdc7da`. Flutter: 99 testes; backend: 259 testes + 3 e2e no CI; sem APK novo. Os estados datados abaixo são históricos.

> Estado observado em 24/11/2026. Radar Promo Brasil: Hatchable v674. Radar Promo Ofertas: Hatchable v3. GitHub `main`: `c94b3600fd1ba76439bc12e229faff2cb9ff8989` (PR #216). O workflow Android agora fixa o app Flutter no commit `2410f24980a12bd30a96393335e2cc094d4b152d`, ainda mantido na branch `codex/android-pelando-inspired-ui-20261124`; o código do APK não foi mesclado à `main` para evitar a divergência histórica da branch. O endpoint `/api/offers` ainda não foi homologado com HTTP 200 por bloqueio `429 usage_limit`. Este índice é a porta de entrada; documentos históricos não substituem a auditoria atual.

Continuidade27/11: fonte0.3.2+5, identidade de assinatura preservada e verificada localmente, guard de release e acessibilidade ampliada aprovados no código b815134. [Resultados e bloqueios atuais](./ANDROID-25-EXECUCAO-INTEGRAL.md#resultado-da-continuidade2711--verificado). Sem APK novo.

## Regra obrigatória

**Toda alteração deve ser registrada na documentação na mesma tarefa e antes de ser considerada concluída.** Consulte [CONTROLE-DE-MUDANCAS.md](./CONTROLE-DE-MUDANCAS.md). A regra vale para código, API, UI, configuração, integrações, banco/migrações, automações, testes, segurança, documentação e implantação.

## Documentos vigentes

- [Continuidade do site: centavos, candidato v4 e pendências de lançamento — 02/12/2026](./CONTINUIDADE-SITE-2026-12-02.md)

- [Auditoria do site público: 25 áreas, correções e validação local — 01/12/2026](./AUDITORIA-SITE-2026-12-01.md)

- [Site público externo: radar-promo-blog e integração de leitura](./SITE-PUBLICO-2026-12-01.md)

- [APK de teste0.3.2+5 solicitado em27/11](./APK-TESTE-0.3.2-2026-11-27.md): APK novo gerado e assinado com identidade preservada; download e checksum no relatório. Versão de teste, sem homologação integral.

- [Execução integral das 25 auditorias Android](./ANDROID-25-EXECUCAO-INTEGRAL.md)

- [Auditoria Android e preservação — 26/11/2026](./ANDROID-AUDIT-2026-11-26.md)

  Inclui a continuidade do tratamento de Retry-After e preservação de favoritos ilegíveis, com testes de regressão.

- [Regra Master e fluxos ponta a ponta](./REGRA-MASTER-E-FLUXOS-PONTA-A-PONTA.md)
- [Controle de mudanças e documentação obrigatória](./CONTROLE-DE-MUDANCAS.md)
- [Auditoria do estado real — 08/11/2026](./AUDITORIA-ESTADO-2026-11-08.md)
- [Arquitetura e limites de execução](./ARQUITETURA-ESTADO-2026-11-08.md)
- [Inventário de rotas e funções implantadas](./INVENTARIO-ROTAS-2026-11-08.md)
- [Inventário técnico completo: 121 rotas, 53 módulos, 71 migrações](./INVENTARIO-TECNICO-COMPLETO-2026-11-08.md)
- [Banco de dados e migrações](./BANCO-DADOS-2026-11-08.md)
- [Operação, filas, crons e recuperação](./OPERACAO-2026-11-08.md)
- [Integrações e IA Gemini](./INTEGRACOES-IA-2026-11-08.md)
- [Matriz de testes e critérios de aceite](./MATRIZ-TESTES-2026-11-08.md)
- [Radar Promo Ofertas Android — adaptação visual e origem dos dados](../mobile/radar_promo_ofertas/docs/PELANDO-INSPIRED-UI-2026-11-24.md)
- [Regra Hatchable ↔ GitHub](./HATCHABLE-GITHUB-SYNC-RULE.md)
- [Release e procedimento de publicação](./RELEASE.md)

## Fontes históricas

- [Auditoria de 30/09/2026](./AUDITORIA-2026-09-30.md): registro histórico, não retrato do estado atual.
- [Documentação de operação 01/10/2026](./OPERACAO-2026-10-01.md): consultar junto com a auditoria atual.
- [Revezamento WhatsApp](./WHATSAPP-REVEZAMENTO.md): procedimento específico; revalidar antes de executar.

## Regra de leitura

Quando houver conflito entre documentação e execução, não presumir que a documentação está certa: abrir achado, inspecionar código/schema/logs, corrigir a fonte correspondente e registrar a reconciliação. Status de integração só pode ser declarado após prova do fluxo real permitido. Nenhum documento transforma recurso planejado em funcionalidade implementada.
