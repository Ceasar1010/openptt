#!/bin/sh
# OpenPTT auto-update: pull the latest image, restart, and roll back if it does not come up healthy.
# For installs that use the published image (docker-compose.portainer.yml / ghcr.io image).
# Put it next to your docker-compose.yml, then run weekly from cron, e.g. Mondays 07:00:
#   chmod 700 update.sh
#   ( crontab -l 2>/dev/null; echo "0 7 * * 1 $PWD/update.sh" ) | crontab -
# Log: update.log in the same folder.
# Container and image names below must match your compose file.
set -u
cd "$(dirname "$0")"
IMG=${OPENPTT_IMAGE:-ghcr.io/ceasar1010/openptt-server:latest}
log() { echo "$(date -u +%FT%TZ) $*" >> update.log; }

old=$(docker image inspect -f "{{.Id}}" "$IMG" 2>/dev/null || echo none)
if ! docker compose pull -q >> update.log 2>&1; then log "pull failed; still running ${old#sha256:}"; exit 1; fi
new=$(docker image inspect -f "{{.Id}}" "$IMG")
if [ "$old" = "$new" ]; then log "up to date (${new#sha256:})"; exit 0; fi

docker compose up -d >> update.log 2>&1
for i in $(seq 1 30); do
  [ "$(docker inspect -f "{{.State.Health.Status}}" openptt 2>/dev/null)" = healthy ] && break
  sleep 3
done
if [ "$(docker inspect -f "{{.State.Health.Status}}" openptt 2>/dev/null)" = healthy ]; then
  log "updated ${old#sha256:} -> ${new#sha256:} ($(docker exec openptt wget -qO- http://127.0.0.1:8080/api/config))"
  docker image prune -f --filter "until=720h" >/dev/null 2>&1   # drop untagged images older than 30 days
else
  log "NEW IMAGE UNHEALTHY, rolling back to ${old#sha256:}"
  docker tag "$old" "$IMG" && docker compose up -d >> update.log 2>&1
  exit 1
fi
