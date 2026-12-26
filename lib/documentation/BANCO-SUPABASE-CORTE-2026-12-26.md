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
