#!/usr/bin/env bash
# Instalador idempotente do worker EC2 do Radar (fases 2-5, 2026-12-26).
# Nao sobrescreve /etc/radar-worker/worker.env e NAO habilita timers live:
# timers nascem desabilitados; habilitar e ato explicito apos dry-run validado.
set -euo pipefail
APP_DIR="${RADAR_WORKER_DIR:-/opt/radar-worker}"
ENV_DIR=/etc/radar-worker
REPO="${RADAR_REPO:-https://github.com/emersongabriel29-pixel/radar-promo-brasil.git}"

free -m; df -h /; uptime
command -v node >/dev/null || { echo "node ausente"; exit 1; }
node --version

if [ -d "$APP_DIR/.git" ]; then git -C "$APP_DIR" pull --ff-only; else git clone --depth 1 "$REPO" "$APP_DIR"; fi
cd "$APP_DIR"
npm ci --omit=dev --ignore-scripts

sudo mkdir -p "$ENV_DIR"
if [ ! -f "$ENV_DIR/worker.env" ]; then
  sudo tee "$ENV_DIR/worker.env" >/dev/null <<'EOF'
# Preencher valores pelo fluxo seguro (nunca repo/chat). Nomes em workers/ec2-jobs.json.
RADAR_WORKER_OWNER=
supabase_db_enabled=true
supabase_cutover_approved=true
supabase_routing_complete=true
supabase_db_bridge_url=
SUPABASE_DB_BRIDGE_SECRET=
CONNECTOR_ENCRYPTION_KEY=
TELEGRAM_BOT_TOKEN_1=
radar_pilot_mode=pilot
radar_pilot_max_per_destination_day=2
EOF
  sudo chmod 600 "$ENV_DIR/worker.env"
fi

for job in shopee aliexpress lomadee autopilot telegram offer-expiry-48h price-history-snapshot api-health; do
  sudo tee "/etc/systemd/system/radar-worker-${job}.service" >/dev/null <<EOF
[Unit]
Description=Radar worker EC2 ${job}
After=network-online.target
[Service]
Type=oneshot
WorkingDirectory=${APP_DIR}
EnvironmentFile=${ENV_DIR}/worker.env
ExecStart=/usr/bin/env node workers/ec2-worker.mjs ${job} --live
MemoryMax=512M
TimeoutStartSec=900
EOF
done
sudo systemctl daemon-reload
echo "Worker instalado em ${APP_DIR}; timers NAO habilitados. Dry-run: set -a; . ${ENV_DIR}/worker.env; node workers/ec2-worker.mjs telegram"
