#!/usr/bin/env bash
# Deploy: the container runs the new version and reports healthy.
#
# Runs ON THE SERVER, sent there and started by .github/workflows/deploy.yml.
# Needs VERSION.

set -uo pipefail
# Healthy alone is not enough (since 31.10.2026): the previous
# version is healthy too, so a deploy in which compose did not
# replace the container passed this check. The container must run
# the tag being deployed.
IMAGE=$(docker inspect --format '{{.Config.Image}}' abcwspinania-app-prod 2>/dev/null || echo "missing")
if [ "${IMAGE##*:}" != "$VERSION" ]; then
  echo "ERROR: abcwspinania-app-prod runs '$IMAGE', expected tag '$VERSION'."
  exit 1
fi
echo "abcwspinania-app-prod runs $IMAGE"
echo "Waiting for the app to report healthy..."
for i in $(seq 1 16); do
  APP=$(docker inspect --format='{{.State.Health.Status}}' abcwspinania-app-prod 2>/dev/null || echo "missing")
  echo "Attempt $i/16: app = $APP"
  if [ "$APP" = "healthy" ]; then
    echo "Deployment confirmed."
    exit 0
  fi
  sleep 15
done
echo "ERROR: the app did not become healthy within 4 minutes."
docker logs --tail 80 abcwspinania-app-prod || true
exit 1
