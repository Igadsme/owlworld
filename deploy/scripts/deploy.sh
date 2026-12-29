#!/bin/sh
# Builds this checkout, backs up, switches over, and goes back by itself if the new version is unhealthy.
#   deploy/scripts/deploy.sh             build and deploy
#   deploy/scripts/deploy.sh <image>     deploy an image that was already built
#   deploy/scripts/deploy.sh --rollback  return to the version before the current one
. "$(dirname "$0")/common.sh"
STATE="${STATE_FILE:-.deployed}"
current=$(sed -n 1p "$STATE" 2>/dev/null || true)
previous=$(sed -n 2p "$STATE" 2>/dev/null || true)
case "${1:-}" in
  --rollback)
    [ -n "$previous" ] || { echo 'There is no earlier version to go back to.' >&2; exit 1; }
    image=$previous ;;
  '')
    image="owlworld:$(git rev-parse --short HEAD 2>/dev/null || date -u +%Y%m%d%H%M%S)"
    docker build --tag "$image" .. ;;
  *) image=$1 ;;
esac
start() { (export OWLWORLD_IMAGE="$1"; compose up -d --wait --wait-timeout 120); }
if [ -n "$(compose ps -q backup 2>/dev/null)" ]; then
  echo 'Backing up before the switch.'
  compose exec -T backup sh /backup-loop.sh once
fi
if start "$image"; then
  [ "$image" = "$current" ] || printf '%s\n%s\n' "$image" "$current" >"$STATE"
  echo "Running $image"
else
  compose logs --tail 40 game >&2 || true
  if [ -n "$current" ] && [ "$current" != "$image" ]; then
    echo "$image did not become healthy. Going back to $current." >&2
    start "$current"
  fi
  exit 1
fi
