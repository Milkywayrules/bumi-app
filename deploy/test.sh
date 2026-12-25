#!/usr/bin/env bash
# Builds the three images and tries them together, from an empty database to a restored backup.
# Leaves the images behind as `local/<part>:<version>`, and nothing else.
#   deploy/test.sh [version]
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

export IMAGE_TAG="${1:-dev}" IMAGES=local PULL_POLICY=never
random() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
STACK_NAME="deploy-test-$(random 4)"
export STACK_NAME APP_ENV=local PUBLIC_HOST=kabumi-web PUBLIC_URL=http://kabumi-web:8080 HEALTHCHECKS_PING_KEY=key
export DATABASE_NETWORK="$STACK_NAME-database" PROXY_NETWORK="$STACK_NAME-outside" DATABASE_HOST=database
DATABASE_PASSWORD="$(random 16)"
SERVICE_PASSWORD_WEB="$(random 16)"
SERVICE_PASSWORD_WORKER="$(random 16)"
SERVICE_PASSWORD_AI="$(random 16)"
SERVICE_PASSWORD_AUTH="$(random 16)"
SERVICE_PASSWORD_BACKUP="$(random 16)"
SERVICE_HEX_64_BACKUP="$(random 32)"
SERVICE_HEX_64_AUTH="$(random 32)"
BACKUP_S3_SECRET_ACCESS_KEY="$(random 16)"
export DATABASE_PASSWORD SERVICE_PASSWORD_WEB SERVICE_PASSWORD_WORKER SERVICE_PASSWORD_AI \
  SERVICE_PASSWORD_AUTH SERVICE_PASSWORD_BACKUP SERVICE_HEX_64_BACKUP SERVICE_HEX_64_AUTH BACKUP_S3_SECRET_ACCESS_KEY
export SIGN_UP_EMAILS="sari@example.com" MAIL_FROM="Test <test@example.com>"
export DATABASE_ADMIN_URL="postgres://postgres:$DATABASE_PASSWORD@database/postgres"
export BACKUP_S3_ENDPOINT=http://storage:7070 BACKUP_S3_BUCKET=test-backups BACKUP_S3_ACCESS_KEY_ID=test
export S3_ENDPOINT="$BACKUP_S3_ENDPOINT" S3_BUCKET=test-files S3_ACCESS_KEY_ID=test S3_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_ACCESS_KEY"
export WEB_MEMORY=128m SERVER_MEMORY=512m WORKER_MEMORY=512m OPS_MEMORY=512m
export WEB_CPUS=1 SERVER_CPUS=1 WORKER_CPUS=1 OPS_CPUS=1

compose() { docker compose --progress quiet --file deploy/compose.yaml --file deploy/compose.test.yaml "$@"; }
# No line of a log may hold a password, or what a stranger sent.
no_secrets() {
  local name logs
  logs="$(compose logs --no-color && docker logs "$STACK_NAME-broken" 2>&1)"
  for name in DATABASE_PASSWORD "${!SERVICE_PASSWORD_@}" "${!SERVICE_HEX_64_@}" BACKUP_S3_SECRET_ACCESS_KEY; do
    [[ "$logs" != *"${!name}"* ]] || fail "$name stands in a log"
  done
  [[ "$logs" != *typed-by-a-person* ]] || fail "a log holds what a person sent"
}
ok() { echo "ok: $*"; }
fail() {
  echo "FAIL: $*" >&2
  compose ps --all >&2 || true
  compose logs --no-color --tail 40 >&2 || true
  exit 1
}
clean() {
  docker rm --force "$STACK_NAME-broken" >/dev/null 2>&1 || true
  compose down --volumes --timeout 2 >/dev/null 2>&1 || true
  docker network rm "$DATABASE_NETWORK" "$PROXY_NETWORK" >/dev/null 2>&1 || true
}
trap clean EXIT

# until <what> <seconds> <command…>
until_ok() {
  local what="$1" end=$((SECONDS + $2))
  shift 2
  until "$@"; do
    [[ "$SECONDS" -lt "$end" ]] || fail "$what"
    sleep 1
  done
  ok "$what"
}
in_node() { compose exec -T alarm node --input-type=module --eval "$1"; }
# Whether the alarm service heard a sign in the last seconds. The service itself plays no part in the test.
heard() { in_node "const ago = (await (await fetch('http://127.0.0.1:3000')).json())['$1']; process.exit(ago < 8 ? 0 : 1)"; }
silent() { in_node "const ago = (await (await fetch('http://127.0.0.1:3000')).json())['$1']; process.exit(ago >= 8 ? 0 : 1)"; }
status() { curl -s -o /dev/null -w '%{http_code}' "$site$1"; }
gives() { [[ "$(status "$1")" == "$2" ]]; }
header() { curl -s -D - -o /dev/null "$site$1" | tr -d '\r' | sed -n "s/^$2: //Ip"; }
sql() { compose exec -T database psql --username postgres --no-align --tuples-only --command "$1" "${@:2}"; }

for part in server ops web; do
  docker build --quiet --file deploy/Dockerfile --target "$part" --build-arg "APP_VERSION=$IMAGE_TAG" \
    ${NODE_EXTRA_CA_CERTS:+--secret "id=ca,src=$NODE_EXTRA_CA_CERTS"} ${BUILD_NETWORK:+--network "$BUILD_NETWORK"} \
    --tag "local/$part:$IMAGE_TAG" . >/dev/null
done
ok "the images are built"
for part in server ops; do
  [[ "$(docker run --rm "local/$part:$IMAGE_TAG" node --version)" == "v$(<.node-version)" ]] || fail "$part has another Node"
done

docker network create "$DATABASE_NETWORK" >/dev/null
docker network create "$PROXY_NETWORK" >/dev/null
compose up --detach
site="http://$(compose port kabumi-web 8080)"

until_ok "an empty database becomes a healthy app" 90 gives /api/health 200
[[ "$(curl -s "$site/api/health")" == *"\"version\":\"$IMAGE_TAG\""* ]] || fail "it does not say its version"
until_ok "the page and the API open" 30 heard site
until_ok "the worker works" 30 heard reminders

# Each part has its own settings and no others.
has() { compose exec -T "$1" env | grep -q "$2"; }
for part in kabumi-web kabumi-server; do
  ! has "$part" "ADMIN\|BACKUP\|WORKER\|SERVICE_" || fail "$part has the settings of another part"
done
has kabumi-server DATABASE_WEB_URL || fail "looking at the settings does not work"
has kabumi-server "UV_THREADPOOL_SIZE=64" || fail "slow name servers can hold up the server"

# The page
curl -s "$site/" | grep -q '<div id="root"' || fail "the page is not ours"
gives /bills/anything 200 || fail "an address inside the app does not open"
gives /assets/nothing.js 404 || fail "a missing file does not answer 404"
gives /api/nothing 404 || fail "an unknown address of the API does not answer 404"
script="$(curl -s "$site/" | grep -o '/assets/[^"]*\.js' | head -1)"
[[ "$(header "$script" cache-control)" == *immutable* ]] || fail "a script is not kept by the browser"
[[ -z "$(header /assets/nothing.js cache-control)" ]] || fail "a missing file is kept by the browser"
[[ "$(header / cache-control)" == no-cache ]] || fail "the page is kept by the browser"
node deploy/write-headers.mjs | while read -r _ name value; do
  [[ "$(header /bills/anything "$name")" == "$(node -p "$value")" ]] || fail "the page has another $name"
done
ok "the page has its headers and addresses"

# Signing in. Without a key for email, a local server prints the email.
post() { curl -s -o /dev/null -w '%{http_code}' -b "$cookies" -c "$cookies" -H "Origin: $PUBLIC_URL" --json "$2" "$site$1"; }
cookies="$(mktemp)"
[[ "$(post /api/v1/sign-in/code '{"email":"sari@example.com","locale":"id"}')" == 204 ]] || fail "asking for a code does not work"
code_came() { code="$(compose logs --no-color kabumi-server | sed -n 's/.*Kode masukmu: \([0-9]\{6\}\).*/\1/p' | tail -1)" && [[ -n "$code" ]]; }
until_ok "a code comes by email" 10 code_came
[[ "$(post /api/v1/sign-in "{\"code\":\"$code\"}")" == 204 ]] || fail "the code does not sign in"
[[ "$(curl -s -b "$cookies" "$site/api/v1/me")" == *'"email":"sari@example.com"'* ]] || fail "the session does not work"
ok "a person signs in"

# A reminder. Its hour is 5 in the morning, in a time zone where that has passed.
send() { curl -s -b "$cookies" -H "Origin: $PUBLIC_URL" --json "$2" "$site$1"; }
uuid() { cat /proc/sys/kernel/random/uuid; }
home="$(send /api/v1/homes '{"name":"Rumah","timeZone":"Asia/Jakarta"}' | sed 's/^{"id":"\([^"]*\)".*/\1/')"
bill="{\"clientId\":\"$(uuid)\",\"title\":\"Tagihan\",\"rule\":{\"mode\":\"once\",\"anchorDate\":\"$(date -u -d '-3 days' +%F)\"}}"
send "/api/v1/homes/$home/things" "{\"clientId\":\"$(uuid)\",\"kind\":\"utility\",\"name\":\"Listrik\",\"schedules\":[$bill]}" >/dev/null
zone=UTC && [[ "$(date -u +%-H)" -ge 5 ]] || zone=Asia/Singapore
sql "update app.person_setting set remind_at = '05:00', time_zone = '$zone'" >/dev/null
reminded() { compose logs --no-color kabumi-worker | grep -q "Listrik: Tagihan, sudah lewat"; }
until_ok "a reminder comes by email" 45 reminded
[[ "$(curl -s -b "$cookies" "$site/api/v1/messages")" == *'"name":"Listrik"'* ]] || fail "the app does not show the reminder"
stop="$(compose logs --no-color kabumi-worker | sed -n 's/.*stop-email#\([^ ]*\).*/\1/p' | tail -1)"
gives /stop-email 200 || fail "the page of the link does not open"
[[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$site/api/v1/mail/unsubscribe?token=$stop")" == 204 ]] || fail "the link does not end the emails"
[[ "$(sql "select status from app.channel")" == off ]] || fail "the emails go on"
ok "a link ends the emails"

# A proof, from the browser through the server into the storage and back
files="/api/v1/homes/$home/files"
photo="$(mktemp)"
node --input-type=module --eval 'process.stdout.write((await import("./apps/server/test/photos.ts")).noted.jpeg)' >"$photo"
thing="$(sql "select id from app.thing")"
about="{\"of\":{\"type\":\"thing\",\"id\":\"$thing\"},\"name\":\"Struk.jpg\",\"mediaType\":\"image/jpeg\",\"bytes\":$(wc -c <"$photo")}"
proof="$(send "$files" "$about" | sed 's/^{"id":"\([^"]*\)".*/\1/')"
[[ "$(curl -s -o /dev/null -w '%{http_code}' -b "$cookies" -H "Origin: $PUBLIC_URL" --data-binary "@$photo" "$site$files/$proof/content")" == 200 ]] ||
  fail "a photo does not arrive"
[[ "$(curl -s -b "$cookies" "$site$files/$proof/content" | head -c 2 | od -An -tx1)" == " ff d8" ]] || fail "a photo does not open"
gives "$files/$proof/content" 401 || fail "a stranger opens a photo"
[[ -n "$(compose exec -T storage find /data/test-files/files -type f)" ]] || fail "the photo is not in the storage"
if compose exec -T storage grep -rqa SECRET /data/test-files; then fail "the storage has the place of a photo"; fi
rm "$photo"
ok "a photo is stored without its place, and opens only for the family"

# The backup
copies() { [[ "$(compose logs --no-color kabumi-ops | grep -c "backup stored")" -ge "$1" ]]; }
until_ok "a backup is stored and restored in a test" 60 heard backup
compose logs --no-color kabumi-ops | grep -q "backup restored in a test" || fail "the restore test did not run"
stored() { compose exec -T storage find /data/test-backups -type f -path "*$1*"; }
[[ -n "$(stored hourly/)" && -n "$(stored weekly/)" ]] || fail "the storage has no hourly or no weekly copy"
if compose exec -T storage grep -rqa "PGDMP\|migration" /data/test-backups; then fail "the backup can be read by anyone"; fi
if compose logs --no-color kabumi-ops | grep "does not open" | grep -q '"kind":"weekly"'; then fail "the weekly copy does not open"; fi
ok "nobody can read the backup without the key"

# The first copy is older than the bill, so we need another.
compose exec -T storage sh -c "rm /data/test-backups/hourly/*"
compose restart --timeout 5 kabumi-ops
until_ok "a copy with the bill is stored" 30 copies 2

# Erasing for good: at once the backups know it, then the photo goes, and a restore repeats it.
[[ "$(post "/api/v1/homes/$home/things/$thing/delete" '{"version":1}')" == 20? ]] || fail "a bill does not go to the bin"
[[ "$(post "/api/v1/homes/$home/things/$thing/erase" '{}')" == 20? ]] || fail "a bill cannot be erased"
noted() { [[ -n "$(stored journal/)" && "$(sql "select count(*) from app.journal where copied_at is null")" == 0 ]]; }
until_ok "the backups know what is erased" 90 noted
compose restart --timeout 5 kabumi-worker # else it looks at the bin only once an hour
erased() { [[ "$(sql "select count(*) from app.thing")" == 0 && -z "$(compose exec -T storage find /data/test-files/files -type f)" ]]; }
until_ok "then the bill and its photo are erased" 30 erased
rm "$cookies"

# The steps of deploy/README.md for a real restore, with a copy from before
sql "create database restored" >/dev/null
compose exec -T kabumi-ops node src/fetch-backup.ts newest /tmp/backup >/dev/null
compose exec -T kabumi-ops cat /tmp/backup |
  compose exec -T database pg_restore --username postgres --dbname restored --exit-on-error
[[ "$(sql "select count(*) from migration.done" --dbname restored)" == "$(sql "select count(*) from migration.done")" ]] ||
  fail "the restored database misses something"
[[ "$(sql "select count(*) from app.thing where deleted_at is null" --dbname restored)" == 1 ]] || fail "the old copy does not have the bill"
compose exec -T kabumi-ops cat /tmp/backup.sql |
  compose exec -T database psql --username postgres --dbname restored --set ON_ERROR_STOP=1 --quiet
[[ "$(sql "select count(*) from app.thing where deleted_at = '-infinity'" --dbname restored)" == 1 ]] || fail "a restore brings back what was erased"
[[ "$(sql "select count(*) from auth.session" --dbname restored)" == 0 ]] || fail "somebody is still signed in after a restore"
ok "a backup comes back by hand"

# Somebody with only the key of the storage plants files that look new, and a killed round left a copy.
for time in 2099-01-01T000000Z "$(date -u +%Y-%m-%dT%H%M%SZ)"; do
  compose exec -T storage sh -c "echo planted > /data/test-backups/hourly/$time"
done
compose exec -T kabumi-ops sh -c "mkdir -p /tmp/backups && touch /tmp/backups/left"
compose restart --timeout 5 kabumi-ops
restarted=$SECONDS
until_ok "planted files do not stop the backups" 30 copies 3
heard_again() { [[ "$SECONDS" -gt $((restarted + 9)) ]] && heard backup; }
until_ok "and that is no reason for an alarm" 40 heard_again
! compose exec -T kabumi-ops test -e /tmp/backups/left || fail "a killed round leaves its files"

# The restore test itself has to notice a copy that misses something.
# shellcheck disable=SC2016 # JavaScript, not bash
compose exec -T kabumi-ops node --input-type=module --eval '
  const { restoreWorks } = await import("/app/apps/server/src/backup/restore.ts");
  const works = (rows) => restoreWorks("/tmp/backup", { owner: "postgres", counts: rows }, "/tmp/try");
  process.exit((await works([{ table: "app.person", rows: "1" }])) ? 1 : 0);
' || fail "the restore test accepts other rows"
ok "the restore test refuses other rows"

# The alarms
compose stop --timeout 5 storage
compose restart --timeout 5 kabumi-ops # else it asks the storage only for the next copy, in an hour
until_ok "a storage that is away raises the alarm" 30 silent backup
compose stop --timeout 5 kabumi-worker
until_ok "a stopped worker raises the alarm" 30 silent reminders
heard site || fail "a stopped worker took the site down"
compose stop --timeout 5 database
until_ok "without the database the server says so" 30 gives /api/health 503
until_ok "and that raises the alarm" 30 silent site
gives / 200 || fail "the page needs the database"
compose stop --timeout 5 kabumi-server
[[ "$(curl -s -o /dev/null -w '%{http_code}' -H 'X-Secret: typed-by-a-person' "$site/api/x?q=typed-by-a-person")" == 502 ]] ||
  fail "the page does not say that the server is away"
# A server that breaks off in the middle of an answer
docker run --detach --name "$STACK_NAME-broken" --network "${STACK_NAME}_default" --env SERVER_ADDRESS=alarm:3000 \
  "local/web:$IMAGE_TAG" >/dev/null
broken() {
  docker exec "$STACK_NAME-broken" wget -q -O /dev/null --header 'X-Secret: typed-by-a-person' \
    "http://127.0.0.1:8080$1" 2>&1 || true
}
until_ok "another page starts" 20 docker exec "$STACK_NAME-broken" wget -q -O /dev/null http://127.0.0.1:8080/
[[ -n "$(broken "/api/broken?q=typed-by-a-person")" ]] || fail "the answer did not break off"

no_secrets
ok "no log holds a password or what a person sent"
echo "deploy/test: passed"
