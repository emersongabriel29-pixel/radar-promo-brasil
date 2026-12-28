# Documentação oficial — Radar Promo Brasil

> Estado em 28/12/2026: Hatchable v731 live; coleta e publicação
> desligadas; **piloto Telegram NO-GO**; WhatsApp contido com 0 destinos
> válidos. Religar só no 100%, no final, com ordem nova e separada de Emerson.
> Detalhe e P0: [ESTADO-PILOTO-2026-12-28.md](./ESTADO-PILOTO-2026-12-28.md).
> Documentos históricos e superados estão marcados como tal neste índice
> e não substituem o estado atual.

## Regra obrigatória

**Toda alteração deve ser registrada na documentação na mesma tarefa e antes de ser considerada concluída.** Consulte [CONTROLE-DE-MUDANCAS.md](./CONTROLE-DE-MUDANCAS.md). A regra vale para código, API, UI, configuração, integrações, banco/migrações, automações, testes, segurança, documentação e implantação.

## Documentos vigentes

- [Lane manual Mercado Livre (meli.la, preço manual 48h) — 28/12/2026](./LANE-MANUAL-ML-2026-12-28.md)
- [Estado do piloto — v731 live, coleta/publicação desligadas, piloto Telegram NO-GO, P0 abertos — 28/12/2026](./ESTADO-PILOTO-2026-12-28.md)
- [Painel: faixa de saúde, selo seco/real, impacto e busca global — 27/12/2026](./PAINEL-SAUDE-SELO-BUSCA-2026-12-27.md)
- [Mídia inválida cai pra texto — decisão de Emerson — 27/12/2026](./MIDIA-FALLBACK-TEXTO-2026-12-27.md)

- [Pacote Stitch/Emerson — WhatsApp automático + avulso, contenção piloto (allowlist vazia + abertura fechada) — 27/12/2026](./PACOTE-STITCH-WHATSAPP-CONTENCAO-PILOTO-2026-12-27.md)
- [Trio 100% — porta única de política, mídia, tetos conjuntos, cota 429 — 27/12/2026](./PORTA-UNICA-POLITICA-2026-12-27.md)
- [Trio 100% — ranking sem viés, comissão só desempate, dedup canônico e atribuição — 27/12/2026](./RANKING-DEDUP-ATRIBUICAO-2026-12-27.md)
- [Ranking — mais vendidas primeiro, sem limiar fixo — 27/12/2026](./RANKING-MAIS-VENDIDAS-PRIMEIRO-2026-12-27.md)
- [Ranking — gap Mercado Livre corrigido, renormalização e shadow run — 27/12/2026](./RANKING-GAP-ML-2026-12-27.md)

- [Decisão: trava dura WhatsApp manual + DISPATCHING block — 27/12/2026](./DECISAO-TRAVA-WHATSAPP-DISPATCHING-2026-12-27.md)

- [Bloqueadores J4 (vazio honesto sob 429 no feed) e J5 (trava do manual de WhatsApp) — 27/12/2026](./BLOQUEADORES-J4-J5-2026-12-27.md)

- [Bloqueadores J2 (cabeça travada/aging), J6 (48h na leitura/rechecagem no disparo) e J10 (prontidão, só leitura) — 27/12/2026](./BLOQUEADORES-J2-J6-J10-2026-12-27.md)

- [Bloqueios antes de religar — Frente A: piloto seguro Telegram, WhatsApp GROUP×CHANNEL, Shopee teto/anti-repetição — 26/12/2026](./BLOQUEIOS-FRENTE-A-2026-12-26.md)
- [Bloqueios pré-religamento — Frente C: Mercado Livre zero explícito + coerência das telas (sem aprovação humana, Central honesta, Consumo de IA sob CSP, rotas admin) — 26/12/2026](./BLOQUEIOS-FRENTE-C-COERENCIA-ML-ZERO-2026-12-26.md)

- [Menu por destinos + telas Site/App somente leitura — Fases 1-2 — 26/12/2026](./MENU-DESTINOS-SITE-APP-2026-12-26.md)

- [Fase G: rota pública app-feed do site/app, causa do 404 e correção — 26/12/2026](./FASE-G-APP-FEED-2026-12-26.md)

- [Modelo automático de seleção e envio — decisão de Emerson, revoga trava humana da Fase 1 + Fase E canais — 26/12/2026](./MODELO-AUTOMATICO-SELECAO-2026-12-26.md)

- [Regra das 48 horas: expiração automática de ofertas sem preço oficial — 25/12/2026](./REGRA-48H-EXPIRACAO-OFERTAS-2026-12-25.md)
- [Fila de publicações: timeout, freio e alerta — 25/12/2026](./FILA-TIMEOUT-FREIO-ALERTA-2026-12-25.md)
- [Banco/Supabase e limites gratuitos — Fases B+C, fonte única Hatchable, corte preparado e migrador de 68 tabelas (Frente D) — 26/12/2026](./BANCO-SUPABASE-CORTE-2026-12-26.md)
- [Backup restaurável v3 em partes e limites gratuitos — frente B, cron preparado não ativado — 26/12/2026](./BACKUP-E-LIMITES-2026-12-26.md)

- [Segurança Fase 1 (Frente C): safeUrl, SSRF viável, headers/CSP report-only, rate limit e RLS deny-by-default preparado — 25/12/2026](./SEGURANCA-FASE1-2026-12-25.md)

- [Continuidade do site: centavos, candidato v4 e pendências de lançamento — 02/12/2026](./CONTINUIDADE-SITE-2026-12-02.md)

- [Auditoria do site público: 25 áreas, correções e validação local — 01/12/2026](./AUDITORIA-SITE-2026-12-01.md)

- [Site público externo: radar-promo-blog e integração de leitura](./SITE-PUBLICO-2026-12-01.md)

- [Regra Master e fluxos ponta a ponta](./REGRA-MASTER-E-FLUXOS-PONTA-A-PONTA.md)
- [Controle de mudanças e documentação obrigatória](./CONTROLE-DE-MUDANCAS.md)
- [Auditoria do estado real — 08/11/2026](./AUDITORIA-ESTADO-2026-11-08.md) — fotografia de 08/11/2026, não é estado atual
- [Arquitetura e limites de execução](./ARQUITETURA-ESTADO-2026-11-08.md) — fotografia de 08/11/2026, não é estado atual
- [Inventário de rotas e funções implantadas](./INVENTARIO-ROTAS-2026-11-08.md) — fotografia de 08/11/2026, não é estado atual
- [Inventário técnico completo: 121 rotas, 53 módulos, 71 migrações](./INVENTARIO-TECNICO-COMPLETO-2026-11-08.md) — fotografia de 08/11/2026, não é estado atual
- [Banco de dados e migrações](./BANCO-DADOS-2026-11-08.md) — fotografia de 08/11/2026, não é estado atual
- [Operação, filas, crons e recuperação](./OPERACAO-2026-11-08.md) — fotografia de 08/11/2026, não é estado atual
- [Integrações e IA Gemini](./INTEGRACOES-IA-2026-11-08.md) — fotografia de 08/11/2026, não é estado atual
- [Matriz de testes e critérios de aceite](./MATRIZ-TESTES-2026-11-08.md) — fotografia de 08/11/2026, não é estado atual
- [Radar Promo Ofertas Android — adaptação visual e origem dos dados](../mobile/radar_promo_ofertas/docs/PELANDO-INSPIRED-UI-2026-11-24.md)
- [Regra Hatchable ↔ GitHub](./HATCHABLE-GITHUB-SYNC-RULE.md)
- [Release e procedimento de publicação](./RELEASE.md)
- [Preparação do cutover Supabase — 20/11/2026](./SUPABASE-CUTOVER-2026-11-20.md): roteamento preparado; dados e homologação de produção pendentes. Estado final do corte contraditório entre documentos — ver seção de superados.
- [Migração de responsabilidades — worker EC2 fases 2–5 — 26/12/2026](./MIGRACAO-EC2-WORKER-2026-12-26.md)

## Superados/revogados — não usar como regra vigente

Os documentos abaixo continuam no repositório como registro; o que vale
hoje é a coluna da direita. Os 7 documentos com faixa de superado no topo
(28/12/2026) são: `DECISAO-TRAVA-WHATSAPP-DISPATCHING-2026-12-27.md`,
`MENU-DESTINOS-SITE-APP-2026-12-26.md`,
`MODELO-AUTOMATICO-SELECAO-2026-12-26.md`,
`PORTA-UNICA-POLITICA-2026-12-27.md`,
`AUDITORIA-PONTA-A-PONTA-2026-12-27.md`,
`FILA-TIMEOUT-FREIO-ALERTA-2026-12-25.md` e
`BLOQUEIOS-FRENTE-C-COERENCIA-ML-ZERO-2026-12-26.md`.

| Documento | Trecho superado | Vale hoje |
|---|---|---|
| `FILA-TIMEOUT-FREIO-ALERTA-2026-12-25.md` | aprovação humana / travas da Fase 1 | modelo automático 26/12 (`MODELO-AUTOMATICO-SELECAO-2026-12-26.md`); freio 56/672 do mesmo doc continua vigente |
| `MODELO-AUTOMATICO-SELECAO-2026-12-26.md` | pesos de ranking com comissão 5%, vendas ausentes = 0 | comissão só último desempate, renormalização, mais vendidas primeiro (`RANKING-*-2026-12-27.md` ×3) |
| `RANKING-DEDUP-ATRIBUICAO-2026-12-27.md` | gap ML de 23 e pesos do "antes" | gap corrigido 2,00 (`RANKING-GAP-ML-2026-12-27.md`) |
| `BLOQUEIOS-FRENTE-C-COERENCIA-ML-ZERO-2026-12-26.md` e trecho de `AUDITORIA-PONTA-A-PONTA-2026-12-27.md` | "ML fora do piloto" | ML dentro do piloto desde 27/12 22:44, sem coletor automático; lane manual 28/12 |
| `DECISAO-TRAVA-WHATSAPP-DISPATCHING-2026-12-27.md` e `BLOQUEADORES-J4-J5-2026-12-27.md` (parte J5) | trava dura permanente do manual WhatsApp | contenção piloto lista + abertura (`PACOTE-STITCH-WHATSAPP-CONTENCAO-PILOTO-2026-12-27.md`); o DISPATCHING block do mesmo doc continua vigente |
| `PORTA-UNICA-POLITICA-2026-12-27.md` | mídia inválida barra a oferta | mídia inválida cai pra texto, decisão 27/12 22:04 (`MIDIA-FALLBACK-TEXTO-2026-12-27.md`) |
| `MENU-DESTINOS-SITE-APP-2026-12-26.md` | legado arquivado oculto, WhatsApp recolhido | painel de 25 abas visíveis, nenhuma função removida/oculta (`REESTRUTURACAO-PAINEL-2026-12-27.md`) |
| `AUDITORIA-PONTA-A-PONTA-2026-12-27.md` | "piloto aprovado/pronto sem envio" | veredito **no-go** registrado em `ESTADO-PILOTO-2026-12-28.md` |
| `BACKUP-E-LIMITES-2026-12-26.md` (trechos) | ativar cron de backup interno; retenção descoberta 90d; webhook 90/180d | backup interno desligado 27/12, vale externo; descoberta/mídia 48h; webhook 60d (`LIMPEZA-STORAGE-MIDIA-48H-2026-12-27.md` + decisão permanente no próprio doc) |
| `BANCO-SUPABASE-CORTE-2026-12-26.md` (abertura) | "Supabase pausado, RLS preparado não aplicado" | Supabase reativado e RLS aplicado em 26/12; **estado final do corte segue contraditório entre documentos** (flags desligadas × "corte concluído 21:29" no `MIGRACAO-EC2-WORKER-2026-12-26.md`) — não fechar por documento, exige evidência datada |
| Fichas `API-INTEGRATIONS/*` (estado de 08/11) | credenciais "VALIDATED" pré-probe | adendos parecer35 e validações de 26–27/12; lane manual ML 28/12 |
| Inventários e operação de 08/11 | contagens de rotas/funções/crons "ativos" | fotografia histórica; crons de coleta/publicação desligados desde 03/12, só expiração 48h + snapshot (+ retenção de mídia) ativos |

## Histórico de novembro (registro, não é estado atual)

## Menu por destinos + telas Site/App — Fases 1-2 — 26/12/2026

Ver MENU-DESTINOS-SITE-APP-2026-12-26.md neste diretório. Menu Operação/Canais de mensagem (Telegram, WhatsApp recolhido)/Site e App (Site, App)/Análise/Gestão; legado arquivado fora do menu sem apagar código/rotas; telas Site/App somente leitura via GET /api/admin/destinations-health, campo sem fonte = "sem fonte ainda". Coleta/publicação seguem desligadas.

## Design do APK corrigido — 02/12/2026

Ver ANDROID-DESIGN-FIEL-2026-12-02.md. Layout do material enviado aplicado ao Flutter; APK0.4.1+7 de teste,113Flutter/266Node/3e2e e download público/checksum aprovados. Assinatura original preservada. Documento novo espelhado byte a byte, rascunho privado sem deploy. Instalação em aparelho e conclusão integral das25auditorias pendentes. Conteúdos exclusivos abaixo preservados.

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

Registro vigente Android: [matriz das 25 auditorias](./ANDROID-25-EXECUCAO-INTEGRAL.md), PR #221, código 4e4c957. Flutter99/Node259/e2e3 e recursos Android aprovados; sem APK novo. Estados abaixo preservados como histórico.

Continuidade Android de 26/11: limites HTTP e preservação de favoritos, 69 testes aprovados. Consulte a seção final de [ANDROID-AUDIT-2026-11-26.md](./ANDROID-AUDIT-2026-11-26.md).

- [Auditoria Android de 26/11/2026 — resultados e bloqueios](./ANDROID-AUDIT-2026-11-26.md). Fonte Flutter: PR #221; Hatchable v674/v3 sem deploy nesta tarefa.

## Continuidade — auditoria independente de 08/11/2026

- [Diagnóstico e proposta incremental de exclusão de medicamentos](./AUDITORIA-CONTINUIDADE-2026-11-08.md): evidências locais, divergências públicas, falhas da suíte, recuperação de PRs e limites de acesso.
- A versão Hatchable desta nova verificação é **não verificada**. Os números de versões mencionados acima são históricos; esta proposta em branch não foi implantada.


## Parecer consolidado das 35 seções — 08/11/2026

- [Relatório atual e matrizes A–E](./AUDITORIA-CONTINUIDADE-2026-11-08.md): consultar o último adendo **Parecer consolidado das 35 seções do prompt mestre**.
- [Rastreabilidade dos 35 itens](./audit-evidence/2026-11-08/coverage-35.json).
- [Comparação dos 77 arquivos](./audit-evidence/2026-11-08/comparison-77.json), [caminhos exclusivos](./audit-evidence/2026-11-08/path-differences.json) e [recuperação dos 44 PRs](./audit-evidence/2026-11-08/recovery-44.json).
- [Testes de runtime/integrações](./audit-evidence/2026-11-08/runtime-checks.json), [OAuth](./audit-evidence/2026-11-08/oauth-checks.json), [qualidade/headers/licenças](./audit-evidence/2026-11-08/quality-checks.json) e [documentação oficial consultada](./audit-evidence/2026-11-08/official-documentation.json).
- Parecer de liberação: **REPROVADO**. Cobertura documental não certifica operação. Espelho privado no WIP Hatchable; produção permanece v664 sem novo deploy.


## Adendo de remediação — 08/11/2026

Correções implementadas, validação e pendências: [Remediação da auditoria](./REMEDIACAO-AUDITORIA-2026-11-08.md). Produção observada v664; alterações desta rodada em preparação, sem equivaler a implantação.

Matriz de acompanhamento: [efeito das correções nas 35 seções](./STATUS-REMEDIACAO-35-ITENS-2026-11-08.md).


## Remediação Android — 16/11/2026

- [Correções do backend independente e imagens](./REMEDIACAO-ANDROID-2026-11-16.md): mudanças preparadas e limites externos; consultar adendo final.


## Comunidade Android — 17/11/2026

- [Conta, votos, comentários e avisos](./COMUNIDADE-ANDROID-2026-11-17.md): código testado, WIP preparado, publicação bloqueada e limites reais.

## Publicação autorizada — 20/11/2026

- [Radar Promo Ofertas v3](./DEPLOY-OFERTAS-V3-2026-11-20.md): publicação live, API 429, sem APK; original v672 preservado.

## APK de teste entregue — 20/11/2026

- [Resultado Android](./ANDROID-BUILD.md): versão 0.3.0+3 ARM64, 18,4 MB; análise, 10 testes, build e assinatura aprovados. Não homologado em aparelho; limites do backend preservados.

## Auditoria completa do aplicativo — 20/11/2026

- [Relatório de 30 áreas](./AUDITORIA-APP-2026-11-20.md): parecer não pronto para produção; correções em branch/WIP, 15 testes Flutter, 260 unitários, 6 navegador e compilação Android aprovados.
- [Evidências](./evidence/app-audit-2026-11-20.json).

- APK 0.3.1+4: [resultado e assinatura](./ANDROID-BUILD.md#apk-031-entregue--20112026), fonte c050315; registro GitHub 908980c, sem deploy.

## Fontes históricas

- [Auditoria de 30/09/2026](./AUDITORIA-2026-09-30.md): registro histórico, não retrato do estado atual.
- [Documentação de operação 01/10/2026](./OPERACAO-2026-10-01.md): consultar junto com a auditoria atual.
- [Revezamento WhatsApp](./WHATSAPP-REVEZAMENTO.md): procedimento específico; revalidar antes de executar.

## Regra de leitura

Quando houver conflito entre documentação e execução, não presumir que a documentação está certa: abrir achado, inspecionar código/schema/logs, corrigir a fonte correspondente e registrar a reconciliação. Status de integração só pode ser declarado após prova do fluxo real permitido. Nenhum documento transforma recurso planejado em funcionalidade implementada.
