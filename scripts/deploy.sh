#!/usr/bin/env bash
# Sends the current code to the media server, takes a backup there, and restarts the stack.
#   scripts/deploy.sh            server and, if built, the browser app and the Android app file
# The browser app is whatever is in apps/mobile/dist (make it with: pnpm --filter @forget-me-not/mobile build:web).
# The Android app file is whatever scripts/android-install.sh --build last produced.
set -euo pipefail
cd "$(dirname "$0")/.."

HOST="${LOG_HOST:-media-server}"
# The folder there still has the name the app had when it was set up.
DIR="clio"

ssh "$HOST" "mkdir -p ~/$DIR/src ~/$DIR/web"

rsync -az --delete \
  --exclude='node_modules/' --exclude='dist/' --exclude='.expo/' \
  --include='/package.json' --include='/pnpm-lock.yaml' --include='/pnpm-workspace.yaml' \
  --include='/tsconfig.base.json' --include='/.dockerignore' \
  --include='/packages/***' --include='/apps/' --include='/apps/server/***' \
  --include='/apps/mobile/' --include='/apps/mobile/package.json' --include='/deploy/***' \
  --exclude='*' \
  ./ "$HOST:$DIR/src/"

rsync -az deploy/compose.yaml deploy/compose.proxy.yaml deploy/compose.model.yaml deploy/compose.shares.yaml deploy/shares.Caddyfile deploy/backup.sh deploy/restore-test.sh deploy/server-init.sh deploy/speech-model.mjs deploy/set-mail.py deploy/set-setting.py deploy/set-secret.py "$HOST:$DIR/"

# The speech service keeps its model here, and shared pages are put there. Made by us so they are not created as root.
ssh "$HOST" "cd ~/$DIR && data=\"\$(grep -E '^DATA_DIR=' .env | tail -1 | cut -d= -f2-)\" && mkdir -p \"\$data/models\" \"\$data/shares/pages\""

if [ -f apps/mobile/dist/index.html ]; then
  rsync -az --delete --exclude='/forget-me-not.apk' apps/mobile/dist/ "$HOST:$DIR/web/"
  echo "browser app sent"
else
  echo "no browser build in apps/mobile/dist; skipped"
fi

# The Android app file, so the phone can download and install it from the server.
APK=apps/mobile/build/forget-me-not.apk
if [ -f "$APK" ]; then
  rsync -az "$APK" "$HOST:$DIR/web/forget-me-not.apk"
  echo "Android app sent"
fi

# There is a real log in there. A backup goes first, because a new version may change the database when it starts.
# On a server without a stack yet there is nothing to back up.
ssh "$HOST" "cd ~/$DIR && if docker compose ps --status running --services 2>/dev/null | grep -qx backup; then docker compose exec -T backup /bin/bash /backup.sh once; else echo 'nothing is running yet, so no backup'; fi"

ssh "$HOST" "cd ~/$DIR && docker compose up -d --build --remove-orphans 2>&1 | tail -15 && docker compose ps --format 'table {{.Service}}\t{{.Status}}'"

# Its settings are a file of ours that may have changed, and it reads them only when it starts.
ssh "$HOST" "cd ~/$DIR && if docker compose ps --services 2>/dev/null | grep -qx shares; then docker compose restart shares 2>&1 | tail -1; fi"

# Voice notes need the speech model. Downloaded once; a quick check after that.
ssh "$HOST" "cd ~/$DIR && docker compose exec -T app node --input-type=module - < speech-model.mjs"
