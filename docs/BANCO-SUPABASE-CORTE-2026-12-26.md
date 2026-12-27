# Banco/Supabase e limites gratuitos — Fases B+C (2026-12-26)

Autorização: Emerson, programa completo de recuperação em 2026-12-26,
orçamento R$ 0, coleta/publicação religadas só no fim. Base: Hatchable
v688, GitHub main 9683f54. Nada publicado, nenhuma mensagem enviada,
nenhum cron de coleta/publicação religado, nenhum gasto.

## Decisão técnica (Fase B)

**Fonte única de escrita: banco do Hatchable.** O Supabase (pausado
desde 2026-12-19, reativável por até ~1 ano) NÃO é banco principal hoje
e o corte NÃO foi feito. Motivo medido em 2026-12-26: 136 arquivos de
`api/`+`lib/` importam `db` direto de `hatchable`; só 2 usam o adaptador
`lib/radar-db.js` (`api/ai/card/[id].js`, `api/admin/db-provider-health.js`);
755 ocorrências de `db.query(`. Ligar `supabase_db_enabled` dividiria a
escrita (split-brain).

Proteção implementada: o adaptador só usa Supabase com três chaves
explícitas, todas `default = false` em `hatchable.toml` —
`supabase_db_enabled`, `supabase_cutover_approved`,
`supabase_routing_complete` (`lib/db-provider-core.js`, núcleo puro
testado). Uma ou duas chaves = Hatchable. Sem fallback silencioso.

### Roteiro de corte (quando Emerson decidir; exige ele reativar o Supabase)

1. Emerson reativa o projeto no dashboard do Supabase (login dele; nenhum
   agente tem essa credencial) e confirma plano Free/região. Sem isso,
   nada abaixo anda. Prazo de restauração: ~1 ano da pausa (19/12/2026).
2. Backup externo novo dos dois lados no mesmo dia (Hatchable: export
   completo + manifesto SHA-256 + restore isolado, como em 25/12:
   68 tabelas, 364.817 linhas; Supabase: dump após reativar).
3. RLS: aplicar `supabase/migrations/20261225120000_rls_deny_by_default.sql`
   (preparado, não aplicado) somente após confirmar que a conexão da
   bridge usa papel com BYPASSRLS/dono; verificar as 3 consultas de
   conferência do arquivo (esperado: vazias). Nenhuma policy permissiva
   sem mapeamento `auth.uid()` -> `accounts` desenhado e testado.
4. Roteamento completo: trocar os 136 imports diretos pelo adaptador
   (ou injeção equivalente), teste-guarda verde provando 0 imports
   diretos em produção, sincronizado Hatchable↔GitHub com hash.
5. Reconciliação: contagens e checksums por tabela Hatchable × Supabase
   (em 20/11 o destino tinha catálogo copiado e operacionais zeradas —
   estado velho, não confiar); janela de escrita congelada (crons de
   coleta/publicação desligados, como hoje) durante a cópia final.
6. Corte: ligar as três chaves juntas, readiness/health, smoke de
   leitura/escrita controlada sem publicar oferta nem enviar mensagem.
7. Rollback: desligar as três chaves volta ao Hatchable SOMENTE se
   nenhuma escrita nova tiver ido ao Supabase; depois da primeira
   escrita, rollback exige reconciliação reversa — por isso o passo 5
   congela escrita e o passo 6 é janela curta e vigiada.
8. Retenção pós-corte: mesma política da Fase C; Supabase Free pausa
   após ~1 semana de inatividade e não tem backup baixável — o export
   externo mensal continua obrigatório.

Alternativa considerada e rejeitada por ora: ficar no Hatchable para
sempre. É viável (deploy v688 roda com 68 tabelas; o limite Free de 50
só bloqueou tabela NOVA), mas mantém teto de 2h DB time/mês e 1GB de
storage da conta. A decisão final é de Emerson; o código não força
nenhum dos lados.

## Limites gratuitos e consumo (Fase C)

Medido ao vivo em 2026-12-26: 68 tabelas (limite Free 50/projeto),
200 índices, readiness 200/SETUP_REQUIRED, operacional 53%, 0 ofertas
APPROVED, queueHealth IDLE, crons ativos só snapshot diário +
expiração 48h. Volumes: affiliate_discovery_snapshots 215.539,
affiliate_discovery_items 100.444 (raw_data jsonb = 133.803.835 bytes
lógicos; DISCOVERED 76.970 + CAPTURED 16.049 parados desde 03/12),
publications 16.640, offer_price_history 14.236, offers 11.689,
webhook_events 3.078. Consumo real da conta (calls/DB time/storage)
não é exposto pelo MCP — confirmar no console; nenhum percentual é
afirmado sem essa leitura. Há um 2º projeto ativo na conta disputando
os mesmos tetos.

Aplicado nesta fase:
- Migration 072: DROP de 7 índices duplicados (200 -> 193), cada um
  com equivalente mantido (unicidade preservada onde havia par único),
  rollback comentado no arquivo. Sem tabela nova, sem DELETE.
- `api/data.js`: LIMIT defensivo nas 6 listas do dashboard que não
  tinham (categories/groups 500, monitors/schedules 200, queues/
  integrations 100). Contagens atuais (13 categorias, 20 grupos) não
  mudam; o custo por refresh para de crescer sem teto.

Não aplicado, preparado e medido (exige autorização específica +
backup do mesmo dia, porque é expurgo):
- Agregar snapshots intra-dia antigos: 215.539 linhas -> 117.663
  grupos (marketplace, external_id, dia) = até ~97.876 linhas a menos
  mantendo o último ponto do dia. Histórico de preço de oferta
  (offer_price_history) não entra: é ativo, não se expurga.
- Zerar `raw_data` de itens terminais/duplicados antigos (DUPLICATE
  955 linhas / ~2,1 MB lógicos) e, só após decidir o destino dos
  95.347 pendentes parados, dos expirados: até ~120 MB lógicos.
  Postgres não devolve storage sem VACUUM — medir no console antes.
- Consolidar 68 -> 50 tabelas: 19 tabelas vazias são funcionalidades
  (whatsapp_connections, affiliate_sales, video_studio_projects...);
  apagá-las perde funcionalidade e fundir as ~30 tabelas de
  settings/config (1-2 linhas) é refactor grande nos 136 arquivos.
  Não é viável com segurança nesta fase; regra adotada: nenhuma tabela
  nova (reusar ledger/config existentes, como na Fase 1), e a decisão
  estrutural (consolidar × Supabase × plano pago) fica com Emerson,
  com os números acima. Orçamento segue R$ 0.

Retenção adotada (política, execução só com autorização de expurgo):
nunca expurgar offers/offer_price_history/publications PUBLISHED/
vendas/cliques; expirar estado vencido sem DELETE (regra 48h ativa);
bruto repetido (snapshots intra-dia >90d, raw_data terminal >90d,
webhook_events processados >180d, cache de IA >30d) só após backup
externo verificado do dia + quarentena. Export externo mensal com
manifesto SHA-256 e restore isolado testado.

## Frente A — roteamento completo dos imports de db (2026-12-26)

Passo 4 do roteiro de corte executado em código local (clone de
migração, sem push/deploy, coleta/publicação seguem desligadas):
138 arquivos de produção (`api/`, `lib/` e `server.js`) que importavam
`db` direto de `hatchable` passaram a importar do adaptador
`lib/radar-db.js` (padrão já usado por `api/ai/card/[id].js` e
`api/admin/db-provider-health.js`; `server.js` usa `./lib/radar-db.js`).
Demais imports (`config`, `storage`, `scheduler`, `ai`, `email`,
`webhooks`, `browser`) continuam vindos de `hatchable`. Com as três
flags desligadas o comportamento é idêntico: o adaptador delega ao
Hatchable.

Exceções nomeadas (únicos imports diretos restantes, provados pelo
teste-guarda em `tests/db-provider-fase-bc.test.mjs`, que falha se
arquivo de produção importar `db` de `hatchable` fora desta lista ou
se uma exceção deixar de importar):

- `lib/radar-db.js` — o próprio adaptador, quem decide o provedor.
- `api/admin/supabase-migration.js` — `db as sourceDb` é a FONTE da
  migração/reconciliação (Hatchable) e o destino é a ponte Supabase;
  rotear a fonte pelo adaptador faria, após o corte, a migração ler
  do Supabase para o Supabase.

Considerados e roteados pelo adaptador (não são exceção): backup
(`lib/backups.js`, `api/backups.js` — backup segue o provedor ativo;
antes do corte é o Hatchable, depois passa a ser o Supabase, que é o
banco vivo) e health de provedor (`api/admin/db-provider-health.js`
já usava o adaptador; o probe direto da ponte em
`api/admin/supabase-health.js`/`db-provider-health.js` importa
`lib/supabase-db.js`, não o Hatchable).

A flag `supabase_routing_complete` continua `default = false`: o
roteamento está completo no código e provado pelo teste-guarda, mas
ligar a flag faz parte do corte (passo 6), decisão de Emerson após
reconciliação/RLS/backup. Sincronização Hatchable↔GitHub deste
roteamento: pendente (trabalho local, sem push nesta frente).
Rollback: reverter o commit do roteamento; sem escrita nova em
nenhum banco, pois as flags não mudaram.

## Frente D — migrador ampliado para 68 tabelas + pacote de corte (2026-12-26)

Passo 5 do roteiro (reconciliação) preparado em código local sobre a
Frente A (`ba9a0b1`), sem push/deploy e sem tocar em nenhum banco:
`lib/supabase-migration.js` + `api/admin/supabase-migration.js` saem de
17 para as **68 tabelas** de usuário (67 do inventário de 2026-11-08 +
`ingestion_batches`; `standalone_session_revocations` existe só na
migration 022 e não está no banco vivo, fora da allowlist).
Colunas/PK/FK reconstruídas das migrations e conferidas contra a
allowlist anterior: 17/17 idênticas, exceto `offers.sub_id` (migration
048), que faltava e entrou (offers: 40 → 41 colunas).

- **Ordem segura de FK**: a ordem das chaves de `MIGRATION_TABLES`
  (`MIGRATION_TABLE_ORDER`) põe toda tabela depois das que suas FKs
  referenciam (`dependsOn` por tabela; `validateMigrationConfig()`
  prova e o GET da rota expõe ordem/dependências). Começa em
  `accounts` → `categories` → `promo_groups` → `monitors` → `offers`
  → conexões → `schedules` → `publications` → `click_events`…
- **PK/checkpoint por tabela**: as 68 têm PK (simples ou composta);
  checkpoint = offset da leitura ordenada pela PK, gravado na mesma
  transação do upsert em `private.radar_full_migration_batches`.
  Tabela sem PK futura só migra se declarar `uniqueKey` (índice único
  não parcial NOT NULL) como alvo do `ON CONFLICT`; sem PK e sem
  uniqueKey o migrador falha fechado
  (`MIGRATION_TABLE_WITHOUT_CONFLICT_KEY`), nunca duplica em retomada.
- **Sequences nomeadas** para ajuste pós-carga (6 BIGSERIAL):
  `activity_log_id_seq`, `click_events_id_seq`, `lead_events_id_seq`,
  `meli_notification_events_id_seq`, `security_events_id_seq`,
  `webhook_events_id_seq`. Ação confirmada `sequences` faz
  `setval = MAX(id)` no destino; o dry-run reporta `needsReset`.
- **Dry-run somente leitura** (`action=dry-run`, sem confirmação, só
  SELECT nos dois lados): schema (colunas/PK da fonte via
  `current_schema()` sem JOIN em `information_schema`; destino via
  `public` + `pg_constraint`), contagens (UNION ALL só das tabelas
  existentes em cada lado), checksum por tabela (md5 por linha sobre
  `jsonb_build_object` das colunas da allowlist, agregado na ordem da
  PK, `TimeZone=UTC` forçado na consulta — comparável entre sessões),
  checkpoint/remaining por run e estado das sequences. Erro por
  tabela/fase é reportado sem derrubar o dry-run; tabela faltante no
  destino (as 6) aparece em `summary.destMissing`. Checksum das
  tabelas grandes de descoberta é varredura completa: pode ser
  desligado com `checksum:false` ou limitado com `tables:[...]`.
- **Run ids novos do corte**: `supabase-corte-20261226-pass1` (padrão)
  e `-pass2`; os de 2026-12-03 seguem aceitos para status, mas o
  checkpoint antigo pularia offsets sem recopiar linhas alteradas.
- **DDL das 6 tabelas revisado e commitado**
  (`supabase/migrations/20261226_corte_6_tabelas.sql`): colunas/PK
  conferem com as migrations; correção da revisão — a FK
  `offers → monitors` nasce **NOT VALID** porque `offers` já tem dados
  no destino e `monitors` nasce vazia (validar na criação falharia);
  `VALIDATE CONSTRAINT` roda depois da cópia de `monitors`. Arquivo
  provado em PGlite: aplica 2× (idempotente), RLS ligado nas 6 sem
  policy, FK valida após a cópia.

Pacote de corte, na ordem (nada executado nesta frente):
1. Emerson (ou agente com o painel) cola o DDL das 6 tabelas no SQL
   Editor do Supabase e confere as consultas de verificação do arquivo
   (RLS=true nas 6, nenhuma policy). A bridge não executa DDL.
2. Sincronizar este código GitHub ↔ Hatchable (hash) e deployar com as
   três flags ainda desligadas.
3. `action=dry-run` (checksum ligado): confirmar `destMissing` vazio;
   qualquer drift de coluna/PK que ele apontar nas 62 tabelas antigas
   vira DDL adicional no painel antes de copiar.
4. Cópia tabela a tabela na ordem do GET (`action=run` confirmado,
   retomável pelo checkpoint), com escrita congelada como hoje.
5. `action=sequences` + `ALTER TABLE public.offers VALIDATE
   CONSTRAINT fk_offer_tenant_monitor` no painel.
6. Dry-run final: `inSync` nas 68 (schema+contagem+checksum) antes de
   ligar as três flags juntas (passo 6 do roteiro).

Alerta de cota, sem expurgo: a fonte tem ~445MB e a cota Free do
Supabase é 500MB; o destino já guarda cópia parcial de dezembro, mas
descoberta (`affiliate_discovery_items`/`snapshots`, ~336MB na fonte)
pode estourar a cota na cópia completa. O migrador não apaga nada em
nenhum lado; expurgo/retenção é decisão separada de Emerson, e o
dry-run (contagens dos dois lados) é a medição para decidir.
Rollback: reverter o commit local; nenhum banco foi alterado.

## Frente F — checksum sem set_config + validação de conteúdo (2026-12-26)

Base: GitHub main `475f531`, Hatchable v700 live, flags desligadas,
banco ativo Hatchable. Dry-run ao vivo da Frente E: 68 tabelas nos dois
lados, PKs batem, destino 362.312 × fonte 364.821 linhas, divergentes
só `offer_price_history` (-2.502), `marketplace_api_audit` (-4),
`operational_backups` (-2) e `security_events` (-1). Checksums da
fonte falharam: o gateway do Hatchable bloqueia `set_config`.

Correções (sem copiar dado, sem ligar flag, sem expurgar/publicar):

- `buildChecksumSql` não usa mais `set_config('TimeZone','UTC')`. Cada
  coluna é normalizada para texto pelo tipo real lido de
  `information_schema` (`udt_name`, os dois lados): `timestamptz` via
  `to_char(col AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
  (instante em UTC, independe do fuso da sessão; `infinity` vira texto
  explícito porque `to_char` devolveria NULL), `timestamp`/`date`/`time`
  com formato fixo, `timetz` convertido a UTC, `numeric` com
  `trim_scale`, `json` canonicalizado via `::jsonb`, demais tipos
  `::text`. Sem os tipos a função falha fechado
  (`MIGRATION_CHECKSUM_TYPES_REQUIRED`) em vez de gerar checksum não
  comparável. Linha = md5 do `jsonb_build_object` de textos (NULL, ''
  e 'null' distintos), agregado na ordem da PK com `COLLATE "C"` nas
  chaves textuais (ordenação não depende da collation de cada banco).
- Checksum em lotes ordenados pela PK (`limit`/`offset`): padrão
  20.000 linhas/lote, `affiliate_discovery_items` 5.000 (raw_data
  jsonb grande), `affiliate_discovery_snapshots` 20.000. O checksum da
  tabela é a concatenação dos checksums dos lotes; erro de lote é
  reportado com offset/código/mensagem e a tabela fica não comparável,
  sem derrubar o dry-run. Como uma chamada inteira das tabelas grandes
  estoura o timeout do gateway (~47s via MCP), o dry-run aceita faixa
  (`checksumOffset`/`checksumMaxBatches`/`checksumBatchSize`) para
  validar faixa a faixa, e os dois lados rodam em paralelo.
- `offers.sub_id` removida da allowlist (offers 41 → 40 colunas): o
  dry-run provou que a coluna não existe em nenhum dos dois bancos;
  mantê-la quebrava checksum e o `DO UPDATE` do upsert. Se um dia a
  migration 048 for aplicada nos dois lados, ela volta à allowlist.
- Dry-run passa a reportar `typeMismatches` por tabela (tipo da mesma
  coluna diferente entre fonte e destino) e `summary.typeMismatch`;
  divergência de tipo tira a tabela de `schemaMatch`/`inSync`.

Como as 3 flags são ligadas de fato (investigação, nada ligado):
`hatchable.toml` declara `supabase_db_enabled`,
`supabase_cutover_approved` e `supabase_routing_complete` como
`[[config]]` com `default = false`. O `config.get` do SDK devolve o
valor salvo pelo dono na aba Configure/Setup do console Hatchable; sem
valor salvo, vale o `default` do toml. Em 2026-12-26 nenhum valor
salvo das três existe (não aparecem nos `env_vars` do projeto; só os
13 segredos), ou seja, vale `false`/`false`/`false` e o adaptador
`lib/radar-db.js` mantém Hatchable. Não há ferramenta MCP para salvar
config: ligar é ação do Emerson no console. Passo exato do corte
(quando ele decidir, após cópia + dry-run final `inSync` nas 68):
console Hatchable → projeto Radar Promo Brasil → Configure/Setup →
salvar as três flags como verdadeiras (`true`) juntas → conferir
`GET /api/admin/db-provider-health` retornando `provider: SUPABASE`
(o adaptador relê as flags a cada query, com cache de decisão de 5s
por isolate; sem redeploy). Rollback: salvar qualquer uma das três
como falsa (ideal: as três) no mesmo lugar → provider volta a
HATCHABLE em até ~5s por isolate; só é rollback limpo se nenhuma
escrita nova tiver ido ao Supabase — depois da primeira escrita, exige
reconciliação reversa (passo 7 do roteiro). Editar o `default` no
toml + deploy também ligaria, mas é o caminho errado: mistura código
com decisão operacional e o rollback viraria outro deploy.

Rollback desta frente: reverter o commit nos dois ambientes conferindo
hashes; nenhum dado foi copiado ou alterado.
