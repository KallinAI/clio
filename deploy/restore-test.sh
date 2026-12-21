#!/usr/bin/env bash
# Proves the latest backup can be restored: loads it into a brand-new database,
# starts a brand-new app container on it with the backed-up key material, and
# compares what came back with the live system. Touches nothing in the live stack.
# Run on the media server from ~/log-my-life:  ./restore-test.sh
set -euo pipefail
cd "$(dirname "$0")"

# Read single settings out of an env file without running it as a script.
setting() { grep -E "^$1=" "$2" | tail -1 | cut -d= -f2-; }
BACKUP_DIR="$(setting BACKUP_DIR .env)"
[ -n "$BACKUP_DIR" ] || { echo "BACKUP_DIR is not set in .env"; exit 1; }

latest="$(ls -1d "$BACKUP_DIR"/data/20*Z 2>/dev/null | tail -1 || true)"
[ -n "$latest" ] || { echo "No backup found in $BACKUP_DIR/data"; exit 1; }
echo "Testing backup: $latest"
(cd "$latest" && sha256sum --check --quiet SHA256SUMS) && echo "checksums ok"

id="lml-restore-$$"
net="$id-net"; dbc="$id-db"; appc="$id-app"
work="$(mktemp -d)"
cleanup() {
  docker rm -f "$appc" "$dbc" > /dev/null 2>&1 || true
  docker network rm "$net" > /dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

docker network create "$net" > /dev/null
docker run -d --name "$dbc" --network "$net" --network-alias db \
  -e POSTGRES_USER=lml -e POSTGRES_PASSWORD=restore-test -e POSTGRES_DB=lml \
  --tmpfs /var/lib/postgresql/data pgvector/pgvector:pg17 > /dev/null
for _ in $(seq 1 60); do
  docker exec "$dbc" pg_isready -U lml -d lml > /dev/null 2>&1 && break
  sleep 1
done
sleep 2

docker exec -i "$dbc" pg_restore --no-owner --no-privileges -U lml -d lml < "$latest/db.dump"
echo "database restored"

# Start the app on the restored database using the secrets from the backup, not the live ones.
backup_secret="$(setting AUTH_SECRET "$BACKUP_DIR/keys/env")"
[ -n "$backup_secret" ] || { echo "No AUTH_SECRET in the backed-up key material"; exit 1; }
docker run -d --name "$appc" --network "$net" \
  -e DATABASE_URL=postgres://lml:restore-test@db:5432/lml \
  -e BASE_URL=http://localhost:8787 -e AUTH_SECRET="$backup_secret" \
  log-my-life-app > /dev/null
ok=""
for _ in $(seq 1 30); do
  if docker exec "$appc" node -e "fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then ok=1; break; fi
  sleep 1
done
[ -n "$ok" ] || { echo "The app did not start on the restored database"; docker logs "$appc" | tail -20; exit 1; }
echo "app starts on the restored database"

count_sql="select (select count(*) from \"user\") || ' users, ' || (select count(*) from things) || ' things, ' || (select count(*) from entries) || ' entries, ' || (select count(*) from entry_links) || ' links'"
restored="$(docker exec "$dbc" psql -U lml -d lml -At -c "$count_sql")"
live="$(docker compose exec -T db psql -U lml -d lml -At -c "$count_sql")"
echo "restored: $restored"
echo "live:     $live"

mkdir -p "$work/uploads"
tar -C "$work" -xzf "$latest/uploads.tar.gz"
restored_files="$(find "$work/uploads" -type f | wc -l | tr -d ' ')"
echo "uploads in backup: $restored_files files"

if [ "$restored" = "$live" ]; then
  echo "RESTORE TEST PASSED (counts match the live system as of this moment)"
else
  echo "RESTORE TEST: counts differ. Expected if records were added after the backup was taken; otherwise investigate."
  exit 3
fi
