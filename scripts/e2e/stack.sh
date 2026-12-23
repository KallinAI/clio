#!/usr/bin/env bash
# A throwaway copy of the server for trying the phone app on the Android emulator.
# Fresh database and uploads folder every run; nothing here touches the real server.
# Speech, the model, Immich and the calendar are stand-ins on this machine, so nothing typed here leaves it.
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
# Notes are filled in by a stand-in that knows a few fixed words (see fake-model.mjs).
export MODEL_URL=http://127.0.0.1:8795/v1
export MODEL_NAME=stand-in
# Photos come from a stand-in Immich with a few made-up ones from today and from years before. Connect it with the key "stand-in-key".
export IMMICH_URL=http://127.0.0.1:8796
# So does a calendar. Connect it with http://127.0.0.1:8797/private-stand-in/basic.ics
export CALENDAR_LOCAL_HOSTS=127.0.0.1:8797
# Books and shows are looked up in a stand-in that knows a few, like "Medium Raw" and "The Bear".
export LOOKUP_STAND_IN=http://127.0.0.1:8798
unset SMTP_URL WEB_DIR ANTHROPIC_API_KEY MODEL_PROVIDER MODEL_API_KEY

echo "work folder: $WORK"
(cd apps/server && npx tsx src/cli/create-user.ts tester@example.test Tester)
node scripts/e2e/proxy.mjs 8791 8792 &
proxy=$!
node scripts/e2e/fake-speech.mjs 8794 &
speech=$!
node scripts/e2e/fake-model.mjs 8795 &
model=$!
(cd apps/server && exec npx tsx test/fake-immich.ts 8796) &
immich=$!
node scripts/e2e/fake-calendar.mjs 8797 &
calendar=$!
(cd apps/server && exec npx tsx test/fake-catalogs.ts 8798) &
catalogs=$!
trap 'kill $proxy $speech $model $immich $calendar $catalogs 2>/dev/null || true' EXIT
cd apps/server && npx tsx src/index.ts
