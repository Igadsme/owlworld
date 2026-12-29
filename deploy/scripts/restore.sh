#!/bin/sh
# Replaces the live database with a backup. Usage: deploy/scripts/restore.sh <file.dump | latest> --yes
. "$(dirname "$0")/common.sh"
source="${1:-}"
if [ -z "$source" ]; then
  echo "Usage: restore.sh <file.dump | latest> --yes" >&2
  compose exec -T backup sh -c 'ls -1 /backups/owlworld-*.dump 2>/dev/null || echo "No backups yet."'
  exit 2
fi
[ "${2:-}" = --yes ] || { echo 'This replaces every account and all progress. Add --yes to continue.' >&2; exit 2; }
if [ "$source" = latest ]; then
  # Copies made by this script are the state someone wanted to leave, so they are not the latest backup.
  file=$(compose exec -T backup sh -c 'ls -1 /backups/owlworld-*Z.dump | tail -n 1' | tr -d '\r')
elif [ -f "$source" ]; then
  file=/tmp/restore.dump
  compose cp "$source" "backup:$file"
else
  file="/backups/$(basename "$source")"
fi
compose exec -T backup pg_restore --list "$file" >/dev/null
echo 'Keeping a copy of the current database first.'
compose exec -T backup sh /backup-loop.sh once -before-restore
compose stop game
# One transaction: a failed restore leaves the current data as it was.
if ! compose exec -T backup pg_restore --clean --if-exists --no-owner --single-transaction --dbname=owlworld "$file"; then
  compose start game
  echo 'Restore failed; nothing was changed.' >&2
  exit 1
fi
compose up -d --wait game proxy
echo "Restored from $file"
