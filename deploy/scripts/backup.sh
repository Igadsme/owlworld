#!/bin/sh
# Takes a backup now. Usage: deploy/scripts/backup.sh [folder to copy it to]
. "$(dirname "$0")/common.sh"
compose exec -T backup sh /backup-loop.sh once
if [ $# -gt 0 ]; then
  latest=$(compose exec -T backup sh -c 'ls -1 /backups/owlworld-*Z.dump | tail -n 1' | tr -d '\r')
  mkdir -p "$1"
  compose cp "backup:$latest" "$1/"
  echo "Copied to $1/$(basename "$latest")"
fi
