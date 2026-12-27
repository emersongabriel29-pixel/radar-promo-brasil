# Migração de responsabilidades — worker EC2 (fases 2–5)

Data: 2026-12-26. Autorização de Emerson: "Executa as fases 2 a 5".
Desenho: EC2 = processamento pesado/coleta/fila/publicação; Supabase = banco
central (corte concluído 21:29, retenção 48h ativa); Hatchable = painel e
funções leves. Modelo vigente intacto: ranking composto, freio 56/destino e
672 total, regra 48h ofertas+descoberta, preço oficial ≤24h, piloto Telegram
2/destino/dia nos 8 canais, orçamento R$ 0.

## O que foi construído nesta etapa

- `workers/ec2-worker.mjs` — runner de um job de `api/jobs/` fora do
  Hatchable, contra o Supabase pela mesma ponte HTTPS. Padrão **dry-run**
  (`{dryRun:true}`, sem efeito); live exige `--live` **e**
  `RADAR_WORKER_OWNER=ec2` (dono único por rotina, anti-duplicação).
  Pré-voo reporta nomes de env ausentes, nunca valores.
- `workers/ec2-jobs.json` — manifesto: 8 jobs (shopee, aliexpress, lomadee,
  autopilot, telegram, offer-expiry-48h, price-history-snapshot, api-health),
  fase, cadência e nomes de env exigidos.
- `deploy/ec2/install.sh` — instalador idempotente na EC2: mede RAM/disco,
  clona/atualiza o repo, `npm ci --omit=dev --ignore-scripts`, cria
  `/etc/radar-worker/worker.env` (600, nunca sobrescrito) e units systemd
  por job com `MemoryMax=512M`. **Timers nascem desabilitados**; habilitar é
  ato explícito após dry-run validado.
- `tests/ec2-worker.test.mjs` — manifesto, dry-run padrão, trava de dono,
  env ausente por nome.

## Fases e estado

2. Worker EC2 em dry-run — código pronto; instalação/medição na EC2 e
   dry-run contra o Supabase dependem de (a) acesso à instância via EC2
   Instance Connect (navegador logado) e (b) provisionar os segredos do
   worker em `/etc/radar-worker/worker.env` pelo fluxo seguro. Nomes:
   `SUPABASE_DB_BRIDGE_SECRET`, `CONNECTOR_ENCRYPTION_KEY`,
   `TELEGRAM_BOT_TOKEN_1` (+ config não secreta `supabase_db_bridge_url`,
   flags `supabase_*=true`, `radar_pilot_*`). Valores vivem hoje só no cofre
   do Hatchable; nunca passam por chat/repo.
3. Coleta piloto contida (Shopee/AliExpress/Lomadee + autopilot) — após 2.
4. Fila Telegram piloto 2/destino/dia, entrega real observada — após 3.
5. Desligamento do lado pesado do Hatchable (crons backup-daily/expiração/
   snapshot aposentados só com substituta validada) — após 4.

Nenhuma rotina antiga desliga antes da substituta testada. Coleta/publicação
seguem desligadas até a fase 3/4 com os tetos acima.

## Rollback

Reverter o commit nos dois ambientes (GitHub ↔ Hatchable, hashes conferidos);
na EC2, `systemctl disable --now radar-worker-*.timer` e remover units —
o Hatchable volta a ser dono sem perda, pois nada foi desligado antes da
substituta validada.
