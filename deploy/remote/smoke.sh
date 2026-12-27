#!/usr/bin/env bash
# Deploy: the public addresses answer as they should.
#
# Runs ON THE SERVER, sent there and started by .github/workflows/deploy.yml.
# Needs BASE_URL.

set -uo pipefail
# Ask nginx on THIS machine under the site's own host name (`--resolve`), not the public address.
# Cloudflare's Bot Fight Mode answers 403 to a curl from a CI runner, and that verdict says nothing
# about whether the release is healthy. `-k`: the request goes to 127.0.0.1, so the certificate
# cannot match; the connection never leaves the machine.
curl() {
  local arg host=""
  for arg in "$@"; do
    case "$arg" in https://*) host="${arg#https://}"; host="${host%%/*}" ;; esac
  done
  command curl -k ${host:+--resolve "${host}:443:127.0.0.1"} "$@"
}

# The value is a space-separated list of accepted HTTP codes.
# /api/messages must never answer a visitor — personal data, closed by
# the gate in front of the API and by the collection's own rule.
# /api/users/login gets an account that does not exist: 401 means the
# database was asked and answered, 500 that it is down — the pages and /admin
# say 200 without a database (checked 26.12.2026). Not /healthz, which would be
# simpler: versions before 0.13.18 do not have it, and going back to one must
# stay green.
declare -A CHECKS=(
  ["${BASE_URL}/"]=200
  ["${BASE_URL}/robots.txt"]=200
  ["${BASE_URL}/sitemap.xml"]=200
  ["${BASE_URL}/api/messages"]=403
  ["${BASE_URL}/api/users/login"]=401
  ["${BASE_URL}/admin"]="200 302"
)
FAILED=0
for url in "${!CHECKS[@]}"; do
  WANT="${CHECKS[$url]}"
  CODE="000"
  DATA=()
  case "$url" in
    */api/users/login)
      DATA=(-H 'Content-Type: application/json' -d '{"email":"smoke-test@example.invalid","password":"not-a-password"}') ;;
  esac
  for attempt in 1 2 3; do
    CODE=$(curl -sS -m 15 -o /dev/null -w "%{http_code}" "${DATA[@]}" "$url" || echo "000")
    case " $WANT " in *" $CODE "*) break;; esac
    echo "  ${url} -> HTTP ${CODE} (attempt ${attempt}/3), retrying in 5 s..."
    sleep 5
  done
  case " $WANT " in
    *" $CODE "*) echo "OK   HTTP ${CODE}  ${url}" ;;
    *) echo "FAIL HTTP ${CODE} (expected ${WANT})  ${url}"; FAILED=1 ;;
  esac
done
if [ "$FAILED" -ne 0 ]; then
  echo "ERROR: at least one public URL did not respond correctly."
  exit 1
fi
echo "Smoke test passed."
