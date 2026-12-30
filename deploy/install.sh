#!/usr/bin/env bash
# OpenPTT guided setup. Creates .env and starts the containers.
set -euo pipefail
cd "$(dirname "$0")"

say() { printf '\n\033[1;33m%s\033[0m\n' "$*"; }
need() { command -v "$1" >/dev/null || { echo "Missing: $1. $2"; exit 1; }; }

need docker "Install Docker: https://docs.docker.com/engine/install/"
docker compose version >/dev/null 2>&1 || { echo "Missing: docker compose plugin."; exit 1; }

if [[ -f .env ]]; then
  read -rp ".env already exists. Overwrite it? [y/N] " ow
  [[ "${ow,,}" == "y" ]] || { echo "Keeping existing .env"; SKIP_ENV=1; }
fi

if [[ -z "${SKIP_ENV:-}" ]]; then
  say "1/4  Your domain"
  read -rp "Domain (e.g. ptt.example.com): " DOMAIN
  say "2/4  Admin account"
  read -rp "Email you will sign up with (becomes admin): " ADMIN_EMAIL
  say "3/4  How will the internet reach this server?"
  echo "  1) Built-in HTTPS: ports 80 and 443 on my router forward to this machine (Caddy + Let's Encrypt)"
  echo "  2) Cloudflare Tunnel running on THIS machine"
  echo "  3) A reverse proxy container or machine (Nginx Proxy Manager, Traefik, ...)"
  read -rp "Choose 1, 2 or 3: " MODE
  BIND_IP=127.0.0.1
  if [[ "$MODE" == "3" ]]; then
    read -rp "This machine's LAN IP the proxy should reach (e.g. 192.168.1.10): " BIND_IP
  fi
  say "4/4  Writing .env"
  cat > .env <<ENV
DOMAIN=$DOMAIN
PUBLIC_URL=https://$DOMAIN
APP_SECRET=$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
ADMIN_EMAIL=$ADMIN_EMAIL
APP_NAME=OpenPTT
CHANNEL_MINUTES=10
BIND_IP=$BIND_IP
HOST_PORT=8787
MODE=$MODE
ENV
  chmod 600 .env
  echo "Saved .env (keep it private; it contains APP_SECRET)."
fi

source .env
PROFILE=()
[[ "${MODE:-1}" == "1" ]] && PROFILE=(--profile caddy)

say "Building and starting containers…"
docker compose "${PROFILE[@]}" up -d --build

say "Waiting for the server to report healthy…"
for i in {1..30}; do
  if docker exec openptt wget -qO- http://127.0.0.1:8080/healthz >/dev/null 2>&1; then echo "OpenPTT is up."; break; fi
  sleep 2
done

cat <<DONE

Next steps
  * Open https://$DOMAIN and sign up with $ADMIN_EMAIL (that account becomes admin).
  * Mode 2 (Cloudflare Tunnel): point the tunnel's public hostname $DOMAIN at http://localhost:${HOST_PORT:-8787}
  * Mode 3 (other proxy): proxy $DOMAIN to http://${BIND_IP}:${HOST_PORT:-8787} with WebSockets enabled.
  * Logs: docker compose logs -f openptt
DONE
