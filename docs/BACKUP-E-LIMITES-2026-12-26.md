# Backup restaurável e limites gratuitos — frente B (2026-12-26)

Autorização: Emerson, "Corrige os bloqueios antes de religar" (auditoria do
portal de 2026-12-26, seções 5, 7 e 8: riscos 2, 3 e 10; Fases 2 e 3).
Escopo desta etapa: código local + testes + commit local. **Sem push, sem
deploy, sem ativar cron, sem apagar dado de produção, sem religar coleta ou
publicação, orçamento R$ 0.** Sincronização GitHub ↔ Hatchable e ativação do
cron aguardam ordem explícita.

## Estado medido em produção (somente SELECT, 2026-12-26)

- 68 tabelas de usuário (+ `__hatchable_migrations`), 364.818 linhas,
  444.702.720 bytes (424,1 MiB) somando `pg_total_relation_size`.
- Descoberta domina: `affiliate_discovery_items` 100.444 linhas / 259,5 MiB
  e `affiliate_discovery_snapshots` 215.539 linhas / 76,6 MiB — juntos
  316 mil linhas e ~79% do banco. Depois: `publications` 16.640 / 35,4 MiB,
  `offers` 11.689 / 34,7 MiB, `offer_price_history` 14.236 / 10,1 MiB,
  `webhook_events` 3.078 / 3,0 MiB. 19 tabelas vazias.
- `offers`: 11.597 ARCHIVED, 75 REJECTED, 17 DUPLICATE_MERGED, 0 aprovadas.
  `publications`: 13.596 CANCELLED, 2.772 PUBLISHED, resto falho/bloqueado.
- Dado mais antigo de descoberta: 2026-10-30/31 (~57 dias). Retenção de
  90 dias hoje cortaria 0 linhas; a de 30 dias cortaria 90.327 itens e
  194.570 snapshots — por isso o mínimo seguro definido é 90 dias.
- `operational_backups`: 2 registros; `accounts`: 2. Crons ativos: só
  `offer-expiry-48h` (horário) e `price-history-snapshot` (diário).
- Limites: teto de tabelas do plano gratuito = 50 (auditoria) — **já
  estourado com 68**. Teto de storage do plano não é exposto pela
  plataforma nem pela documentação consultada; fica configurável
  (`radar_db_storage_limit_mb`, 0 = desconhecido) para preencher com o
  valor do console Hatchable. `db.query` tem teto de 64 MB por chamada e o
  isolate, 128 MB (documentação Hatchable) — é o que inviabilizava o backup
  em memória única.

## Backup (risco 2)

Causa do baseline: o exportador gerava formato v2 com tabelas dinâmicas da
conta, mas `scripts/verify-backup.mjs` só aceitava v1/schema 20 com as 36
tabelas legadas — o backup do produto não restaurava. Além disso o export
tinha teto rígido de 10 mil linhas/tabela e 16 MiB por arquivo, que a conta
real estoura em 5 tabelas.

Correções em `lib/backups.js`, `api/backups.js`, `scripts/verify-backup.mjs`:

- **Verificador aceita v1, v2 e v3**, sempre restaurando em PGlite isolado
  em memória (nenhuma URL de destino é aceita): valida formato, contagens,
  isolamento por conta, uploads por sha256, tabela/coluna desconhecida
  rejeitada antes de inserir, e confere contagens após restaurar. Inserção
  em lotes de 500 para tabelas grandes.
- **Export paginado sem teto de linhas**: `accountSnapshot` pagina cada
  tabela em páginas de 1.000 linhas com cursor keyset pela PK simples
  (fallback OFFSET/ctid), via `to_jsonb` (sem BigInt/Date crus do driver).
- **Backup em partes v3 retomável** (`startChunkedBackup` /
  `advanceChunkedBackup`): manifesto + `part-NNNN.json` no storage
  (`backups/<conta>/<id>/`), checkpoint no manifesto, orçamento de partes
  por execução — nenhuma execução segura a conta inteira no isolate.
  `operational_backups.sha256=''` enquanto RUNNING; ao concluir, sha256
  sobre os hashes das partes na ordem (parte adulterada/faltante muda o
  hash e o verificador rejeita). Uploads entram um por parte, teto de
  8 MiB/arquivo e 64 MiB no total; arquivo grande/ilegível é registrado em
  `skippedFiles`, sem derrubar o backup. `createAccountBackup` mantém a
  rota existente (202 se ainda RUNNING); download v3 entrega manifesto com
  URL assinada por parte e a instrução de restore conferido:
  `node scripts/verify-backup.mjs <diretório-com-manifesto-e-partes>`.
- **Rotina diária preparada, NÃO ativada**: `api/jobs/backup-daily.js`
  (scheduler) retoma o backup em andamento ou inicia o do dia por conta
  ativa, avança dentro do orçamento e reporta quota + retenção em preview.
  O `[[cron]]` em `hatchable.toml` está **comentado e nomeado**
  (`backup-daily`, `47 * * * *` UTC — horário é o mínimo do plano Free e
  serve para retomar backups grandes; backup novo só nasce 1×/dia/conta).
- **Retenção de backups definida**: 14 diários completos + o mais recente
  de cada uma das 4 semanas anteriores (`BACKUP_RETENTION_POLICY`).
  `pruneBackups` é preview por padrão; expurgo só com `apply=true`
  explícito, nunca do backup completo mais novo.
- **Restore testado localmente** com dados sintéticos: 10.200 linhas numa
  tabela só, avanço em orçamentos pequenos com retomada, restauração
  isolada conferindo contagens, tamper de parte e troca de conta
  rejeitados (`tests/backup-limits.test.mjs`). O teste de operações agora
  restaura o v2 com todas as tabelas da conta (>36) — **falha baseline do
  backup zerada** e removida de `tests/known-failures.json`.
- Pendente fora do código: segunda cópia fora do Hatchable e restore
  semanal testado com cópia real baixada (rotina externa; o verificador já
  aceita o diretório baixado). Nenhum backup de produção foi gerado nesta
  etapa.

## Limites e retenção (riscos 3 e 10)

Novo `lib/data-limits.js` (somente leitura; nenhum DELETE):

- `getStorageQuota`: tabelas, bytes totais, 5 maiores tabelas e alertas —
  `TABLE_LIMIT_EXCEEDED/NEAR` e, com teto de storage configurado,
  `STORAGE_NEAR_LIMIT` a 70% e `STORAGE_CRITICAL` a 85%. Consulta única
  via `information_schema` + `pg_total_relation_size`.
- Readiness (`api/readiness.js`) expõe `storageQuota` e `backupStatus`
  (último backup completo, idade, alerta se ausente ou >48 h, backups em
  andamento) fora do cálculo de prontidão — sem tocar em `public/radar.js`.
- `retentionPreview` (dry-run por padrão e único modo): candidatos por
  regra mínima segura — snapshots de descoberta >90 dias mantendo o mais
  recente por identidade; itens de descoberta não vistos há >90 dias
  (recoletáveis); ofertas ARCHIVED/REJECTED/DUPLICATE_MERGED >180 dias;
  publicações CANCELLED >180 dias; webhook events >90 dias. Expurgo real
  continua exigindo backup completo restaurável + decisão explícita, em
  lote limitado (auditoria, Fase 3) — não implementado nesta etapa.
- Configs novas em `hatchable.toml`: `radar_db_table_limit` (padrão 50) e
  `radar_db_storage_limit_mb` (padrão 0 = desconhecido).

## O que falta ativar (ordem de Emerson)

1. Push + deploy sincronizados GitHub ↔ Hatchable conferindo hashes.
2. Descomentar o cron `backup-daily` no mesmo deploy (ou logo após o
   primeiro backup manual conferido).
3. Rodar o primeiro backup completo da conta real, baixar manifesto+partes,
   restaurar com `verify-backup.mjs` em ambiente isolado e guardar a
   segunda cópia fora do Hatchable; repetir o restore semanalmente.
4. Preencher `radar_db_storage_limit_mb` com o teto do console Hatchable.
5. Decidir as 68 tabelas × limite 50 (órfãs) e aprovar o expurgo de
   retenção a partir do preview — só depois do backup pronto.

Rollback: reverter o commit local; nenhum dado de produção foi alterado.

## Retenção de descoberta 48h — decisão permanente (2026-12-26)
Emerson aprovou: snapshots de descoberta e itens de descoberta sem oferta
vinculada com mais de 48 horas saem automaticamente
(`lib/discovery-retention.js`, lote 20 mil/execução, no cron horário
`/api/jobs/offer-expiry-48h`). Itens vinculados a oferta ficam; histórico
de preços (`offer_price_history`), ofertas e publicações intactos.
Webhooks guardam 60 dias. Corte inicial executado sobre a descoberta
parada desde 03/12/2026, reversível pela cópia externa completa de
2026-12-26. Backup diário externo local + cópia semanal no Google Drive.

## Correção do rótulo por provedor (2026-12-29, Frente 2)

Autorização: Emerson, "Faça tudo" (2026-12-29). O readiness media o banco
vivo Supabase (68 tabelas, 385.892.352 bytes em 2026-12-29) mas comparava
com o teto de 50 tabelas do Hatchable Free, gerando `CRITICAL` falso
(`TABLE_LIMIT_EXCEEDED`, `storageLimitBytes=null`). Correção em
`lib/data-limits.js`, sem apagar nada e sem mudar a contagem de tabelas:

- `provider=HATCHABLE`: teto de tabelas (padrão 50,
  `radar_db_table_limit`) e teto de bytes só se configurado
  (`radar_db_storage_limit_mb`, 0 = desconhecido), como antes.
- `provider=SUPABASE`: sem teto de tabelas (`tableLimit=null`,
  `tableRatio=null`, nenhum alerta `TABLE_LIMIT_*`); bytes comparados ao
  teto conhecido do Supabase Free, 500 MB de banco
  (`BANCO-SUPABASE-CORTE-2026-12-26.md`), salvo configuração explícita em
  `radar_db_storage_limit_mb`. Convenção de MB já existente no código:
  1 MB = 1024*1024 bytes, teto = 524.288.000 bytes; 385.892.352 bytes =
  73,6% → `WARNING`/`STORAGE_NEAR_LIMIT` (limiares 70%/85% inalterados).
- `storageQuota` passa a expor `provider`, `storageLimitMb` e
  `storagePercent`. O provedor é o roteado por `lib/radar-db.js`
  (`getDbProvider`), a mesma decisão que escolhe onde a medição roda.
- O banco Hatchable congelado (rollback do corte) continua 68/50 enquanto
  existir; ele não é o banco medido pelo readiness. O alerta cosmético de
  backup interno (`lastComplete=null`, backup real é externo) é frente
  separada e não foi misturado nesta correção.

## Preview de manutenção somente leitura — bloat (2026-12-29, frente 2)

Autorização: Emerson, "Faça tudo" (2026-12-29). Rota nova
`GET /api/admin/maintenance-preview` (admin, somente leitura;
`lib/maintenance-preview.js` + núcleo puro
`lib/maintenance-preview-core.js`, teste
`tests/maintenance-preview.test.mjs` só no GitHub) que vigia o bloat do
banco vivo roteado por `lib/radar-db.js`, no padrão do preview de mídia
(`api/admin/media-retention-preview.js`). Sem DDL, sem VACUUM/TRUNCATE,
sem flag de apply, sem redeploy de Edge Function/segredo: compactar é
decisão separada.

- Por tabela (todas, ordenadas por bytes): total/heap/índices/TOAST+
  outros (`pg_total_relation_size`/`pg_relation_size`/
  `pg_indexes_size`), linhas — `count(*)` exato nas 5 tabelas-alvo
  (`affiliate_discovery_items`, `affiliate_discovery_snapshots`,
  `offers`, `publications`, `offer_price_history`) e `n_live_tup`
  estimado nas demais —, `n_dead_tup`, últimos vacuum/analyze.
- Espaço morto estimado com método nomeado: `EMPTY_TABLE_BYTES` (0
  linhas vivas: faixa [heap, total]) ou `PG_STAT_DEAD_TUPLE_RATIO`
  (`n_dead_tup/(n_live_tup+n_dead_tup)`; piso = razão × heap, teto =
  razão × total). Sem `pg_stat_user_tables` acessível, a rota cai para
  a consulta sem pg_stat e nomeia a limitação (`SEM_PG_STAT`, faixa
  `[null,null]` em tabela com linhas — número não inventado).
  `pgstattuple` não é usado (exigiria extensão instalada).
- Candidatas a compactação: teto de ganho ≥ 1 MiB e (tabela vazia com
  bytes ou dead ratio ≥ 0,2), prioridade ALTA com teto ≥ 10 MiB ou
  dead ratio ≥ 0,5, ordenadas pelo teto de ganho. Totais trazem faixa
  de ganho somada e percentual de storage projetado contra o mesmo teto
  do readiness (Supabase Free 500 MB = 524.288.000 bytes).
- Limite honesto: a faixa é o que uma reescrita/compactação poderia
  liberar; VACUUM comum só reutiliza espaço dentro da tabela e não
  devolve bytes à cota. Inventário que motivou a rota (2026-12-29,
  readiness v734): 68 tabelas, 385.892.352 bytes (73,6% de 500 MB,
  WARNING); items 262.119.424 B, snapshots 40.034.304 B com 0 linhas,
  offers 34.103.296 B, publications 31.637.504 B, offer_price_history
  9.904.128 B — ~300 MiB de bloat estimado pela frente, a confirmar
  pela própria rota.

## Alerta cosmético de backup interno (2026-12-29, Frente 3)

Autorização: Emerson, "Faça tudo" (2026-12-29). Frente separada nomeada
no fim da Frente 2: o readiness expunha `backupStatus.alert=true` para
sempre (`lastComplete=null`, `running=0`), porque a regra era
`!last || ageHours>48` sobre `operational_backups` — mas o backup oficial
é externo desde 2026-12-27 (cron interno desligado; a rotina externa
diária gera, baixa, verifica a restauração isolada e apaga a cópia
interna). Ausência de cópia interna é o desenho, não falha: alerta falso
da mesma classe do `CRITICAL` falso de storage.

Correção em `lib/data-limits.js` (`backupStatusFrom`, função pura
testada em `tests/backup-limits.test.mjs`) e `api/readiness.js` (passa a
ler também o `RUNNING` mais antigo):

- `backupStatus` ganha `mode:'EXTERNAL'`, `scope:'INTERNAL_COPIES_ONLY'`,
  `alertReasons[]`, `oldestRunningAt`, `runningAgeHours` e `note`
  explicando o desenho. Campos antigos (`lastComplete`, `ageHours`,
  `running`, `alert`, `retention`) mantidos.
- `alert=false` no estado normal (sem cópia interna, nada em andamento)
  e com geração em andamento dentro do ciclo diário.
- `alert=true` só no que a medição prova: `BACKUP_RUNNING_STUCK`
  (geração interna `RUNNING` há mais de 24h, além do ciclo diário
  externo) ou `BACKUP_STATUS_CHECK_FAILED` (falha da própria checagem).
- Cópia interna completa antiga continua exposta com `ageHours`, sem
  virar alerta de "sem backup".
- Limite nomeado: o frescor da cópia externa não é visível do readiness;
  quem prova é a rotina externa (manifesto + verificação isolada diária,
  sequência de 7 dias em curso). `alert=false` significa "nenhuma cópia
  interna travada", nunca "backup externo em dia".

Nada apagado, nenhuma rotina religada, coleta/publicação seguem
desligadas. Os espelhos `docs/` e `lib/documentation/` seguem
idênticos, incluindo as seções da Frente 2 e do preview de manutenção.

## Passo 0 somente leitura — critérios da compactação (2026-12-29)

Autorização: Emerson, "Sim" à opção 3 do Chopper (2026-12-29 19:04).
Rota nova `GET /api/admin/passo0-preview` (admin, somente leitura;
`lib/passo0-preview.js` + núcleo puro `lib/passo0-preview-core.js`,
teste `tests/passo0-preview.test.mjs` só no GitHub), no padrão do
preview de manutenção. Sem DDL, sem TRUNCATE/VACUUM, sem flag de
apply, sem redeploy de Edge Function/segredo: compactar segue decisão
separada dele.

- Mede: tamanho total do banco (`pg_database_size`), bytes das 10
  maiores tabelas, `count(*)` exato das 5 alvo, FKs apontando para
  `affiliate_discovery_snapshots` (`pg_constraint`, alternativa
  `information_schema`), soma das relações
  (`pg_total_relation_size`, 68 tabelas) e veredito passa/para.
- Critérios duros do inventário 2026-12-29: snapshots 0 linhas;
  contagens 4.967/0/11.689/16.640/14.236; FKs 0 (só se provado);
  68 tabelas; soma das relações perto de 385.892.352 bytes
  (tolerância 1 MiB, divergência exata sempre nomeada).
- Não provado nunca vira 0: se a ponte atual (`radar-db-bridge`)
  bloquear catálogo/`pg_database_size`, o campo volta
  `proven:false` com `null` e limitação nomeada, e o veredito é
  `PASSA_NO_PROVADO_PARA_NO_NAO_PROVADO`. Soma das relações não é
  `pg_database_size` (números distintos, rotulados).
- Ganho honesto da compactação (preview): faixa 16–68 MiB no total,
  tabela vazia `affiliate_discovery_snapshots` ~38,2 MiB
  (40.034.304 bytes); não prometer 80–100 MiB.

## Compactação apply — allowlist fechada com flag (2026-12-29)

Autorização: Emerson, "Sim" em 2026-12-29 19:14 a compactar agora,
começando pela tabela vazia (~38,2 MiB), com reconfirmação do
Passo 0 e backup externo verificado do dia antes (60 tabelas,
51.741 linhas, restauração isolada OK).

- Rota nova `POST /api/admin/compactacao-apply` (admin;
  `lib/compactacao-apply.js` + núcleo puro
  `lib/compactacao-apply-core.js`, teste
  `tests/compactacao-apply.test.mjs` só no GitHub). Allowlist
  fechada de 4 passos, um comando por chamada, sem CASCADE e sem
  SQL livre: `snapshots-truncate` (TRUNCATE sem CASCADE na tabela
  vazia), `items-vacuum-full`, `publications-vacuum-full`,
  `offers-vacuum-full` (VACUUM FULL, ANALYZE).
  `offer_price_history` fora: ganho provado 0 no preview
  (deadRowsEst 0, gainRangeBytes [0,0]).
- Flag `COMPACTACAO_APPLY_ENABLED` no núcleo: desligada por padrão
  no código final, ligada só durante a execução autorizada e
  desligada de novo ao final (push + deploy nos dois lados).
  Confirmação exata exigida no corpo da chamada.
- Portões dentro da rota, medidos imediatamente antes de cada
  comando pelo Passo 0: provedor SUPABASE, contagens exatas das 5
  alvo iguais ao inventário (4.967/0/11.689/16.640/14.236) e, no
  TRUNCATE, FKs para snapshots provadas em 0. Divergiu, não
  executa. Depois do comando, mede bytes/linhas de novo; erro ou
  timeout da ponte para naquela tabela sem repetir (o comando pode
  ter concluído no servidor).
- Rota de execução: ponte existente (`lib/radar-db.js` ->
  `radar-db-bridge`), sem redeploy de Edge Function, sem segredo
  novo/estacionado, ML não reconectado. Se a ponte bloquear DDL,
  o passo mínimo é o SQL Editor do Supabase pelo roteiro pronto —
  sem forçar. Ganho honesto: faixa 16–68 MiB; não prometer
  80–100 MiB. Coleta/publicação seguem desligadas; compactar não
  religa nada.

- Resultado da execução autorizada (2026-12-29 19:19 -03): Passo 0
  reconfirmado PASSA 6/6 e backup do dia verificado antes; o
  `snapshots-truncate` foi recusado pela ponte com
  `SQL_OPERATION_NOT_ALLOWED` (HTTP 400 da ponte) — DDL segue
  bloqueado no `radar-db-bridge`, mesmo com os catálogos do
  Passo 0 respondendo. Nada mudou: bytes da tabela
  40.034.304 antes/depois, contagens idênticas, soma das relações
  385.892.352. Os VACUUM FULL não foram tentados (mesma classe de
  verbo bloqueada; erro = parar e reportar). Flag desligada de
  novo ao final nos dois lados. Compactação segue pendente do
  passo mínimo do Emerson no SQL Editor do Supabase pelo roteiro
  pronto (um comando por vez, sem CASCADE, evitando minuto 23,
  ~06:17 e ~07:15), ou de decisão separada sobre a ponte/Edge
  Function — sem forçar, sem segredo estacionado.

## Liberacao de DDL na ponte — allowlist fechada (2026-12-29)

Autorizacao: Emerson, "2" em 2026-12-29 19:23 — decisao separada de
liberar DDL na ponte (`radar-db-bridge`) somente para a compactacao
aprovada, com travas. Nao autoriza expor/copiar/registrar valor de
segredo nem mexer nos segredos estacionados do worker; nada religado,
nenhuma oferta/mensagem enviada, ML nao reconectado.

- Ponte (`supabase/functions/radar-db-bridge/index.ts`, so no GitHub;
  Edge Function do Supabase, fora do deploy Hatchable):
  `validateStatement` ganha allowlist FECHADA e EXATA dos 4 comandos
  da compactacao, byte a byte, sem CASCADE, sem parametros e fora de
  transacao (um por chamada `query`): TRUNCATE em
  `affiliate_discovery_snapshots`; VACUUM (FULL, ANALYZE) em
  `affiliate_discovery_items`, `publications` e `offers`.
  `offer_price_history` fora (ganho provado 0). Qualquer variante
  (outra tabela, CASCADE, caixa diferente, comentario) e qualquer
  DDL generico seguem recusados com `SQL_OPERATION_NOT_ALLOWED`.
  Teste `tests/radar-db-bridge-compactacao.test.mjs` (so no GitHub)
  extrai o validador da Edge Function e prova a allowlist: 4/4.
- Flag de execucao continua no Hatchable
  (`COMPACTACAO_APPLY_ENABLED` em `lib/compactacao-apply-core.js`):
  desligada por padrao, ligada so na execucao autorizada e desligada
  ao final com prova ao vivo (409 `COMPACTACAO_APPLY_DISABLED`). A
  allowlist permanente da ponte nao abre comando nenhum alem dos 4.
- Antes de executar: reconfirmar Passo 0 (PASSA 6/6) e backup
  externo verificado do dia imediatamente antes; divergiu, para sem
  compactar. Um comando por vez medindo bytes/linhas depois de cada
  um, evitando o minuto 23 de cada hora, ~06:17 e ~07:15;
  erro/timeout/contagem mudada para naquela tabela sem repetir.
  Ganho honesto: faixa 16–68 MiB; nao prometer 80–100 MiB.
- Redeploy da Edge Function no Supabase e o passo que ativa a
  liberacao; sem ele a ponte viva segue recusando DDL e a flag do
  Hatchable nao deve ser ligada. Coleta/publicacao seguem
  desligadas; compactar nao religa nada (religar so no portal 100%,
  ordem separada).
