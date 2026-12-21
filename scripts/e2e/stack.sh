#!/usr/bin/env bash
# A throwaway copy of the server for trying the phone app on the Android emulator.
# Fresh database and uploads folder every run; nothing here touches the real server.
#   scripts/e2e/stack.sh [work folder]
# Needs the local Postgres (pnpm db:dev). Serves on http://127.0.0.1:8791, which the
# emulator reaches as http://10.0.2.2:8791. Login codes are printed in this output.
# Test account: tester@example.test
set -euo pipefail
cd "$(dirname "$0")/../.."

WORK="${1:-$(mktemp -d)}"
mkdir -p "$WORK/uploads"
docker exec lml-dev-db-1 psql -q -U lml -d lml -c "drop database if exists lml_e2e with (force)" -c "create database lml_e2e" > /dev/null

export DATABASE_URL=postgres://lml:lml@127.0.0.1:54329/lml_e2e
export BASE_URL=http://10.0.2.2:8791
export PORT=8792
export AUTH_SECRET=e2e-only-secret-e2e-only-secret-0123456789
export TRUSTED_ORIGINS=http://127.0.0.1:8791
export UPLOADS_DIR="$WORK/uploads"
export NODE_ENV=production
# Voice notes are "transcribed" by a stand-in that answers with a fixed sentence.
export TRANSCRIBE_URL=http://127.0.0.1:8794/v1
unset SMTP_URL WEB_DIR

echo "work folder: $WORK"
(cd apps/server && npx tsx src/cli/create-user.ts tester@example.test Tester)
node scripts/e2e/proxy.mjs 8791 8792 &
proxy=$!
node scripts/e2e/fake-speech.mjs 8794 &
speech=$!
trap 'kill $proxy $speech 2>/dev/null || true' EXIT
cd apps/server && npx tsx src/index.ts
