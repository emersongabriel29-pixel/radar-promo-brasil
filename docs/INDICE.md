- [Lane manual Mercado Livre (meli.la, preço manual 48h) — 28/12/2026](./LANE-MANUAL-ML-2026-12-28.md)
- [Painel: faixa de saúde, selo seco/real, impacto e busca global — 27/12/2026](./PAINEL-SAUDE-SELO-BUSCA-2026-12-27.md)
# Documentação oficial — Radar Promo Brasil

> Estado observado em 24/11/2026. Radar Promo Brasil: Hatchable v674. Radar Promo Ofertas: Hatchable v3. GitHub `main`: `c94b3600fd1ba76439bc12e229faff2cb9ff8989` (PR #216). O workflow Android agora fixa o app Flutter no commit `2410f24980a12bd30a96393335e2cc094d4b152d`, ainda mantido na branch `codex/android-pelando-inspired-ui-20261124`; o código do APK não foi mesclado à `main` para evitar a divergência histórica da branch. O endpoint `/api/offers` ainda não foi homologado com HTTP 200 por bloqueio `429 usage_limit`. Este índice é a porta de entrada; documentos históricos não substituem a auditoria atual.

## Regra obrigatória

**Toda alteração deve ser registrada na documentação na mesma tarefa e antes de ser considerada concluída.** Consulte [CONTROLE-DE-MUDANCAS.md](./CONTROLE-DE-MUDANCAS.md). A regra vale para código, API, UI, configuração, integrações, banco/migrações, automações, testes, segurança, documentação e implantação.

## Documentos vigentes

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

- [Migração de responsabilidades — worker EC2 fases 2–5 — 26/12/2026](./MIGRACAO-EC2-WORKER-2026-12-26.md)
