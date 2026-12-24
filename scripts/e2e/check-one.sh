#!/usr/bin/env bash
# One browser check on a throwaway server of its own: own ports, own database, own stand-ins.
# check.py runs these, up to eight side by side. By hand:
#   scripts/e2e/check-one.sh <name> [slot, 0 to 7 by check.py itself] [folder that browser-checks goes in]
# Its ports are 8801 plus ten times the slot, and from there: 0 what the browser asks, 1 server, 3 speech,
# 4 model, 5 Immich, 6 calendar, 7 catalogs, 8 shared pages. The check gets the address, the email to log in
# with, the server's log, a folder for pictures, and one with files to pick when it needs some.
set -uo pipefail
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
name=${1:-}; slot=${2:-0}; into=${3:-${TMPDIR:-/tmp}}
CHECKS="$REPO/scripts/e2e/checks"
[ -f "$CHECKS/$name.mjs" ] || { echo "No such check: $name"; exit 2; }
# A folder of its own, since what is in there from the last time goes.
OUT=${into%/}/browser-checks
P=$((8801 + slot * 10)); export DB_NAME=lml_e2e_$slot
WORK=$OUT/work-$slot; log=$OUT/$name/server.log; said=$OUT/$name/said.txt
rm -rf "$WORK" "${OUT:?}/${name:?}"; mkdir -p "$WORK/uploads" "$WORK/shares/pages" "$WORK/files" "$OUT/$name"; : > "$log"
PAGES=shares-slot-$slot
stop() { for n in 0 1 3 4 5 6 7; do for pid in $(lsof -nP -iTCP:$((P + n)) -sTCP:LISTEN -t 2>/dev/null); do kill "$pid" 2>/dev/null; done; done; }
sql() { docker exec lml-dev-db-1 psql -q -U lml -d lml "$@" > /dev/null 2>&1; }
stop
trap 'stop; docker rm -f $PAGES > /dev/null 2>&1; sql -c "drop database if exists $DB_NAME with (force)"; rm -rf "$WORK"' EXIT
sql -c "drop database if exists $DB_NAME with (force)" -c "create database $DB_NAME" || { echo "$name: no database. Is it running? pnpm db:dev"; exit 1; }

cd "$REPO"
export DATABASE_URL=postgres://lml:lml@127.0.0.1:54329/$DB_NAME BASE_URL=http://10.0.2.2:$P PORT=$((P + 1)) AUTH_SECRET=e2e-only-secret-e2e-only-secret-0123456789
export TRUSTED_ORIGINS=http://127.0.0.1:$P UPLOADS_DIR="$WORK/uploads" NODE_ENV=production WEB_DIR="$REPO/apps/mobile/dist"
export TRANSCRIBE_URL=http://127.0.0.1:$((P + 3))/v1 MODEL_URL=http://127.0.0.1:$((P + 4))/v1 MODEL_NAME=stand-in IMMICH_URL=http://127.0.0.1:$((P + 5))
export CALENDAR_LOCAL_HOSTS=127.0.0.1:$((P + 6)) LOOKUP_STAND_IN=http://127.0.0.1:$((P + 7))
export SHARES_DIR="$WORK/shares" SHARE_URL=http://127.0.0.1:$((P + 8)) LOGIN_FILE="$WORK/login.json"
unset SMTP_URL ANTHROPIC_API_KEY MODEL_PROVIDER MODEL_API_KEY
case "$name" in
  # The pages are handed out by the real thing, in the same locked box as on the server.
  shares) docker rm -f $PAGES > /dev/null 2>&1
    docker run -d --name $PAGES --user 1000:1000 --read-only --cap-drop ALL --cap-add NET_BIND_SERVICE --security-opt no-new-privileges:true --tmpfs /data:mode=1777 --tmpfs /config:mode=1777 -p 127.0.0.1:$((P + 8)):8080 -v "$REPO/deploy/shares.Caddyfile:/etc/caddy/Caddyfile:ro" -v "$WORK/shares/pages:/srv/pages:ro" caddy:2 > /dev/null || { echo "$name: no server for the pages"; exit 1; } ;;
  # Made-up files to pick on the Import page.
  import) (cd apps/server && npx tsx "$CHECKS/files/goodreads.mts" "$WORK/files") >> "$log" 2>&1 || { echo "$name: no files"; exit 1; } ;;
  timeline) (cd apps/server && npx tsx "$CHECKS/files/timeline.mts" "$WORK/files" && python3 "$CHECKS/files/timeline-zip.py" "$WORK/files") >> "$log" 2>&1 || { echo "$name: no files"; exit 1; } ;;
esac

(cd apps/server && npx tsx src/cli/create-user.ts tester@example.test Tester && npx tsx src/cli/load-fixture.ts ../../fixtures/sample.jsonl --email tester@example.test) >> "$log" 2>&1
node scripts/e2e/proxy.mjs $P $((P + 1)) >> "$log" 2>&1 &
node scripts/e2e/fake-speech.mjs $((P + 3)) >> "$log" 2>&1 &
node scripts/e2e/fake-model.mjs $((P + 4)) >> "$log" 2>&1 &
(cd apps/server && exec npx tsx test/fake-immich.ts $((P + 5))) >> "$log" 2>&1 &
node scripts/e2e/fake-calendar.mjs $((P + 6)) >> "$log" 2>&1 &
(cd apps/server && exec npx tsx test/fake-catalogs.ts $((P + 7))) >> "$log" 2>&1 &
(cd apps/server && exec npx tsx src/index.ts) >> "$log" 2>&1 &
up=no
for _ in $(seq 1 120); do
  grep -q "Notes are filled in by" "$log" && curl -s -o /dev/null "http://127.0.0.1:$P/api/health" && { up=yes; break; }
  sleep 0.25
done
[ "$up" = yes ] || { echo "$name: the server did not come up"; tail -5 "$log"; exit 1; }

begin=$SECONDS
node "$CHECKS/$name.mjs" "http://127.0.0.1:$P" tester@example.test "$log" "$OUT/$name" "$WORK/files" > "$said" 2>&1
code=$?
echo "$name: $(grep -c '^ok' "$said") ok, $(grep -c '^FAIL' "$said") failed, $((SECONDS - begin)) s"
[ $code = 0 ] || { echo "    exit $code, see $said"; grep -E '^FAIL|Error|error:' "$said" | head -8 | sed 's/^/    /'; }
exit $code
