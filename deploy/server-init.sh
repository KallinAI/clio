#!/usr/bin/env bash
# One-time setup on the media server. Safe to run again: it never overwrites an existing .env.
#   BASE_URL=https://<machine>.<tailnet>.ts.net:8443 ./server-init.sh
set -euo pipefail
cd "$(dirname "$0")"

DATA_DIR="${DATA_DIR:-/mnt/main/personal/clio}"
BACKUP_DIR="${BACKUP_DIR:-/mnt/backup/clio}"

mkdir -p web "$DATA_DIR/db" "$DATA_DIR/uploads" "$DATA_DIR/models" "$DATA_DIR/shares/pages" "$BACKUP_DIR"
chmod 700 "$DATA_DIR" "$BACKUP_DIR"

if [ -f .env ]; then
  echo ".env already exists; left unchanged"
else
  : "${BASE_URL:?Set BASE_URL to the address the app will be opened at}"
  umask 077
  cat > .env <<ENV
# Secrets for this stack. Backed up nightly to $BACKUP_DIR/keys/env.
POSTGRES_PASSWORD=$(openssl rand -hex 24)
AUTH_SECRET=$(openssl rand -hex 32)
BASE_URL=$BASE_URL
DATA_DIR=$DATA_DIR
BACKUP_DIR=$BACKUP_DIR
APP_PORT=8790
BACKUP_UID=$(id -u)
BACKUP_GID=$(id -g)
# Hour of the nightly backup, in UTC.
BACKUP_HOUR_UTC=9
KEEP_DAYS=14
# Fill these in to email login codes. Until then codes are printed to the app's log.
SMTP_URL=
MAIL_FROM=Forget Me Not <login@localhost>
TRUSTED_ORIGINS=
# The public address of the pages you share. See compose.shares.yaml.
SHARE_URL=
ENV
  echo "wrote .env"
fi
