#!/usr/bin/env bash
# Nightly backup of the database, the uploads and the key material.
#   backup.sh once   take one backup now
#   backup.sh loop   take one now if today has none, then one every day at BACKUP_HOUR_UTC
#
# Layout under /backups:
#   data/<UTC timestamp>/db.dump, uploads.tar.gz, SHA256SUMS
#   keys/env                       the settings file that holds the secrets
# Keep keys/ apart from data/ when copying off-site: whoever has both can read everything.
set -euo pipefail

ROOT=/backups
KEEP_DAYS="${KEEP_DAYS:-14}"
HOUR="${BACKUP_HOUR_UTC:-9}"

take_backup() {
  local stamp dest tmp
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  dest="$ROOT/data/$stamp"
  tmp="$dest.partial"
  mkdir -p "$tmp" "$ROOT/keys"

  pg_dump --format=custom --no-owner --no-privileges --file="$tmp/db.dump"
  # A dump that cannot be listed cannot be restored, so check before keeping it.
  pg_restore --list "$tmp/db.dump" > /dev/null
  tar -C /data -czf "$tmp/uploads.tar.gz" uploads
  (cd "$tmp" && sha256sum db.dump uploads.tar.gz > SHA256SUMS)
  mv "$tmp" "$dest"

  install -m 600 /keys/env "$ROOT/keys/env"

  # Remove only this script's own dated folders once they are older than KEEP_DAYS.
  find "$ROOT/data" -mindepth 1 -maxdepth 1 -type d -name '20*Z' -mtime "+$KEEP_DAYS" -exec rm -rf {} +
  echo "$(date -u +%FT%TZ) backup written to $dest ($(du -sh "$dest" | cut -f1))"
}

has_backup_today() {
  compgen -G "$ROOT/data/$(date -u +%Y%m%d)T*Z" > /dev/null
}

seconds_until_next_run() {
  local now target
  now="$(date -u +%s)"
  target="$(date -u -d "today ${HOUR}:00" +%s)"
  if [ "$target" -le "$now" ]; then target="$(date -u -d "tomorrow ${HOUR}:00" +%s)"; fi
  echo $((target - now))
}

case "${1:-once}" in
  once)
    take_backup
    ;;
  loop)
    mkdir -p "$ROOT/data"
    if ! has_backup_today; then take_backup; fi
    while true; do
      sleep "$(seconds_until_next_run)"
      take_backup || echo "$(date -u +%FT%TZ) BACKUP FAILED" >&2
    done
    ;;
  *)
    echo "usage: backup.sh once|loop" >&2
    exit 2
    ;;
esac
