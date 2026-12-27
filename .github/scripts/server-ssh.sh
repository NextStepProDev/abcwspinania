#!/usr/bin/env bash
# Prepares `ssh server` on a GitHub runner — for Deploy, Migrate and Test data.
#
# The server has to prove who it is: its public host key is in the repository
# variable DEPLOY_HOST_KEY (`ssh-ed25519 AAAA…`), taken once from the server
# itself. Until 27.12.2026 every run asked the network for it (`ssh-keyscan`)
# and believed the answer, so whoever sat in between could pose as the server
# and receive the migration's database password.
#
# A new server has a new key: deploy/RESTORE.md, section 8.2.
set -euo pipefail

: "${DEPLOY_HOST:?secret not set}" "${DEPLOY_USER:?secret not set}" "${DEPLOY_SSH_KEY:?secret not set}"
if [[ ! "${DEPLOY_HOST_KEY:-}" =~ ^ssh-ed25519\ [A-Za-z0-9+/]+=*$ ]]; then
  echo "ERROR: the repository variable DEPLOY_HOST_KEY is missing or is not 'ssh-ed25519 AAAA…'." >&2
  echo "On the server: cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub" >&2
  exit 1
fi

umask 077
mkdir -p ~/.ssh
printf '%s\n' "$DEPLOY_SSH_KEY" > ~/.ssh/deploy_key
printf 'abcwspinania %s\n' "$DEPLOY_HOST_KEY" > ~/.ssh/deploy_known_hosts
cat > ~/.ssh/config <<EOF
Host server
  HostName ${DEPLOY_HOST}
  User ${DEPLOY_USER}
  IdentityFile ~/.ssh/deploy_key
  IdentitiesOnly yes
  BatchMode yes
  ConnectTimeout 20
  ServerAliveInterval 30
  HostKeyAlias abcwspinania
  HostKeyAlgorithms ssh-ed25519
  UserKnownHostsFile ~/.ssh/deploy_known_hosts
  GlobalKnownHostsFile /dev/null
  StrictHostKeyChecking yes
EOF
