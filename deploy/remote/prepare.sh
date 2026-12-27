#!/usr/bin/env bash
# Deploy, step 1: configuration in place, old images out, the new one pulled.
#
# Runs ON THE SERVER, sent there and started by .github/workflows/deploy.yml.
# Needs DEPLOY_PATH, GHCR_OWNER, VERSION.

# Stop (red deploy) at the FIRST error — e.g. when `docker compose
# pull` hits a tag that does not exist. Without it the script went
# on, left the old containers and reported success.
set -euo pipefail
FILES="$(cd "$(dirname "$0")/.." && pwd)"
# ⚠️ `cat >`, not `cp --remove-destination`, `mv` or `tar` straight into place:
# nginx.conf is mounted into the container as a single FILE, so a replaced file
# (a new inode) is one the container does not see — nginx would keep the old
# rules until it is recreated.
put() { cat "$FILES/$1" > "$DEPLOY_PATH/$2"; }
put docker-compose.prod.yml docker-compose.prod.yml
put nginx.conf nginx.conf
# Swap must exist before the containers start (idempotent script).
put setup-swap.sh setup-swap.sh
sudo -n bash "$DEPLOY_PATH/setup-swap.sh" || echo "WARNING: swap setup skipped (check passwordless sudo)"
# Backups: the script, the schedule and log rotation go out with
# every deploy (deploy/RESTORE.md). Idempotent; secrets untouched.
# A failure here does not block the site deploy — but it shows in
# the job log.
mkdir -p "$DEPLOY_PATH/backup"
put abc-backup.sh backup/abc-backup.sh
put abc-backup.logrotate backup/abc-backup.logrotate
put setup-backups.sh backup/setup-backups.sh
sudo -n bash "$DEPLOY_PATH/backup/setup-backups.sh" "$DEPLOY_PATH/backup" \
  || echo "WARNING: installing backups failed — see the log above"
# Ports 80/443 answer Cloudflare only (deploy/origin-firewall.sh).
# The ranges come from the nginx.conf written above. On failure
# the previous rules (or none) stay — the site keeps working.
mkdir -p "$DEPLOY_PATH/firewall"
put origin-firewall.sh firewall/origin-firewall.sh
put origin-firewall.service firewall/origin-firewall.service
put setup-origin-firewall.sh firewall/setup-origin-firewall.sh
sudo -n bash "$DEPLOY_PATH/firewall/setup-origin-firewall.sh" "$DEPLOY_PATH/firewall" "$DEPLOY_PATH/nginx.conf" \
  || echo "WARNING: origin firewall not applied — see the log above"
cd "$DEPLOY_PATH"

# ⚠️ CLEANUP MUST GO BEFORE THE PULL. New images do not fit on the
# disk next to all the previous ones, and a pull stopped by a full
# disk ends the deploy red — exactly how anovastudio failed, with
# the disk 99% full of 58 unused images.
# No `docker image prune -af --filter until=...` here: with the
# containerd store the filter lets TAGGED images through, and every
# version since the start of the project piled up. We delete
# explicitly, by tag: images held by containers stay, plus the KEEP
# newest of each repository — enough for a manual rollback without
# GHCR.
# Counted by image ID, not by row (since 31.10.2026, after
# anovastudio #104): one image can carry two tags (`main` and the
# version number after a deploy by `main` or `sha-…`), and as rows
# they took both places — the rollback version got deleted. Every
# tag of the third and older DISTINCT images goes. `<none>` rows are
# skipped before ranking, so the rule does not depend on the
# `dangling=false` filter. Images in use are matched by ID too: by
# name, an image whose tag a later deploy took over stopped being
# protected.
# `|| true` / `|| echo` at the end of every pipeline — with
# `set -euo pipefail` an empty result, a failed `docker images` or
# `docker rmi` would otherwise kill the deploy.
KEEP=2
IN_USE=$(docker ps -aq | xargs -r docker inspect --format '{{.Image}}' \
  | sed 's/^sha256://' | cut -c1-12 | tr '\n' ' ' || true)
# shellcheck disable=SC2043 # one repository today, the loop is ready for a second
for REPO in abcwspinania; do
  docker images "ghcr.io/${GHCR_OWNER}/${REPO}" \
    --filter 'dangling=false' \
    --format '{{.CreatedAt}}\t{{.ID}} {{.Repository}}:{{.Tag}}' \
    | sort -r | cut -f2 \
    | awk -v keep="$KEEP" -v used="$IN_USE" '
        BEGIN { n = split(used, u, " "); for (i = 1; i <= n; i++) inuse[u[i]] = 1 }
        $2 ~ /:<none>$/ { next }
        !($1 in rank) { rank[$1] = ++k }
        rank[$1] > keep && !($1 in inuse) { print $2 }' \
    | while read -r IMG; do
        echo "cleanup: removing $IMG"
        docker rmi "$IMG" || true
      done || echo "WARN: image cleanup for ${REPO} failed — deploy continues"
done
# Layers orphaned by the removed tags (this variant, without a filter, works).
docker image prune -f || true
df -h / | tail -1

# The tag from the VARIABLE, not from .env: a shell variable wins
# over .env, and .env gets the new version only in `release`, after
# the migration. If the migration fails, a manual `up -d` still
# starts the old version.
VERSION="$VERSION" docker compose -f docker-compose.prod.yml pull
# The migration goes through a tunnel to the database, so the
# database must be running before `migrate`. On a new server (first
# run, RESTORE.md section 8) nothing runs — without this line the
# migration would fail, and with it `release`, which is what starts
# the containers. On a running server it does nothing — unless the
# new compose changed the database service or the pull brought a
# newer `postgres:18-alpine` (floating tag, patches): then the
# database restarts here (a few seconds) rather than in `release`.
# It does not touch the app (the app depends on the database, not
# the other way round).
docker compose -f docker-compose.prod.yml up -d --wait postgres
