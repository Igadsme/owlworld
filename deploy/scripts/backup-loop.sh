#!/bin/sh
# Runs in the backup container: one compressed dump a day, checked before older ones are removed.
set -eu
umask 077
run() {
  file="/backups/owlworld-$(date -u +%Y%m%dT%H%M%SZ).dump"
  pg_dump --format=custom --no-owner --file="$file.partial"
  # An unreadable dump must never count as a backup.
  pg_restore --list "$file.partial" >/dev/null
  mv "$file.partial" "$file"
  find /backups -name 'owlworld-*.dump' -mtime "+${KEEP_DAYS:-14}" -delete
  echo "Backed up to $file ($(du -h "$file" | cut -f1))"
}
if [ "${1:-loop}" = once ]; then
  run
  exit
fi
while :; do
  run || echo 'Backup failed; trying again in an hour.' >&2
  # Restarts do not add extra dumps: wait until the newest one is a day old.
  while [ -n "$(find /backups -name 'owlworld-*.dump' -mmin -1440 | head -n 1)" ]; do sleep 600; done
  sleep 60
done
