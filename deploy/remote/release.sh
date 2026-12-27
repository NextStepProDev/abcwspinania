#!/usr/bin/env bash
# Deploy, step 3: the new version starts, nginx takes its configuration.
#
# Runs ON THE SERVER, sent there and started by .github/workflows/deploy.yml.
# Needs DEPLOY_PATH, VERSION.

set -euo pipefail
cd "$DEPLOY_PATH"
# Store the resolved version in the server's .env, so a later MANUAL
# `docker compose pull/up -d` uses the same tag, not an old pin.
if grep -q '^VERSION=' .env; then
  sed -i "s/^VERSION=.*/VERSION=${VERSION}/" .env
else
  echo "VERSION=${VERSION}" >> .env
fi
docker compose -f docker-compose.prod.yml up -d
# nginx.conf is bind-mounted from the host, so `up -d` alone does not load a change to it.
# ⚠️ `nginx -s reload` only sends a signal, and its exit code says nothing about the new
# rules being taken: nginx refuses some changes on the fly (another key of a limit_req
# zone), keeps the old ones and writes why to its own log. That was a green deploy
# without the new limits, in enjoytheride and abcwspinania (22-23.12.2026). The proof is
# a new worker process; without one, nginx is restarted (1-2 s) and has to come up.
ngx() { docker compose -f docker-compose.prod.yml exec -T nginx "$@" < /dev/null; }
newest_worker() { ngx pgrep -f 'nginx: worker process$' | sort -n | tail -1; }
ngx nginx -t || exit 1
BEFORE=$(newest_worker || true)
ngx nginx -s reload || exit 1
TAKEN=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
  sleep 1
  NOW=$(newest_worker || true)
  if [ -n "$NOW" ] && [ "$NOW" != "$BEFORE" ]; then TAKEN=1; break; fi
done
if [ -z "$TAKEN" ]; then
  echo "WARNING: nginx refused the new configuration on the fly, restarting it:"
  docker compose -f docker-compose.prod.yml logs --since 1m nginx 2>&1 | grep -F '[emerg]' || true
  docker compose -f docker-compose.prod.yml restart nginx || exit 1
  sleep 3
  if [ -z "$(newest_worker || true)" ]; then
    echo "ERROR: nginx did not come up after the restart."
    docker compose -f docker-compose.prod.yml logs --tail 20 nginx || true
    exit 1
  fi
fi
echo "nginx runs the new configuration."
