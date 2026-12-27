#!/usr/bin/env bash
# Integration test of the backend image and compose.yaml: builds the real image
# and runs the stack under its own project name, image tag and host port, then
# removes all of it.
#
# Usage: scripts/stack-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/engine.sh

COMPOSE_PROJECT_NAME=mkfa-test-$$-$(date +%s)
MKFA_IMAGE=$COMPOSE_PROJECT_NAME
MKFA_PORT=0 # any free port
POSTGRES_PASSWORD=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')'/@:%' # must survive unescaped
SERVE_PASSWORD=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')'/@:%'
LOG_LEVEL=info
export COMPOSE_PROJECT_NAME MKFA_IMAGE MKFA_PORT POSTGRES_PASSWORD SERVE_PASSWORD LOG_LEVEL
first_serve_password=$SERVE_PASSWORD
scratch=build/$COMPOSE_PROJECT_NAME
mkdir -p "$scratch"

compose() { scripts/compose.sh "$@"; }

cleanup() {
    status=$?
    trap - EXIT
    if [ "$status" -ne 0 ]; then
        echo "stack-test: FAILED; container logs:" >&2
        compose logs --no-color --tail 60 >&2 || true
    fi
    compose down --volumes --remove-orphans --timeout 10 >/dev/null 2>&1 || status=1
    engine image rm "$MKFA_IMAGE" >/dev/null 2>&1 || true
    rm -rf "$scratch"
    left=$(engine ps -aq --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME")
    [ -z "$left" ] || { echo "stack-test: containers left behind: $left" >&2; status=1; }
    exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

check() { # NAME EXPECTED ACTUAL
    if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: expected '$2', got '$3'"; exit 1; fi
}
has() { # NAME TEXT PATTERN
    if grep -qE -- "$3" <<<"$2"; then echo "ok   $1"; else echo "FAIL $1: no '$3' in: $2"; exit 1; fi
}
lacks() { # NAME TEXT PATTERN
    if grep -qE -- "$3" <<<"$2"; then echo "FAIL $1: '$3' found"; exit 1; else echo "ok   $1"; fi
}
get() { # PATH: status and body, from inside the server container
    engine exec "$server" node -e '
        fetch("http://127.0.0.1:3000" + process.argv[1], { headers: { authorization: "Bearer SECRETTOKEN" } })
            .then(async (r) => console.log(r.status, await r.text()))' "$1"
}
eventually() { # NAME EXPECTED PATH
    for _ in $(seq 60); do
        got=$(get "$3" 2>&1 || true)
        [ "$got" != "$2" ] || break
        sleep 1
    done
    check "$1" "$2" "$got"
}
database_accepts() { # NAME SECONDS: waits until the database takes connections, while it is running
    local end=$((SECONDS + $2)) said
    until said=$(engine exec "$db" pg_isready -h 127.0.0.1 -U mkfa 2>&1); do
        if [ "$(engine inspect "$db" --format '{{.State.Running}}')" != true ]; then
            echo "FAIL $1: the database has stopped"
            exit 1
        fi
        if [ "$SECONDS" -ge "$end" ]; then
            echo "FAIL $1: not within $2 s, pg_isready says '$said', the log ends with:"
            engine logs --tail 5 "$db" 2>&1
            exit 1
        fi
        sleep 1
    done
    echo "ok   $1"
}
sql() { engine exec "$db" psql -U mkfa -d "${2:-mkfa}" -v ON_ERROR_STOP=1 -Atc "$1"; }
serve_sql() { engine exec "$db" psql -U mkfa_serve -d mkfa -v ON_ERROR_STOP=1 -Atc "$1" 2>&1; }
connected() { sql 'select distinct usename from pg_stat_activity where client_addr is not null'; }
refused() { # NAME SQL: the role of the server may not run it
    has "serve cannot $1" "$(serve_sql "$2" || true)" '^ERROR: +(permission denied|must be owner)'
}
login() { # USER PASSWORD [DATABASE]: over the network, as the server connects
    engine exec -w /app/server -e PGUSER="$1" -e PGPASSWORD="$2" -e PGDATABASE="${3:-mkfa}" "$server" node -e '
        import("postgres").then(async ({ default: postgres }) => {
            const sql = postgres({ max: 1 });
            const [row] = await sql`select current_user as name`.catch((error) => [{ name: error.code }]);
            console.log(row.name);
            await sql.end();
        })'
}
# Tables without the grants of ADR-1017 for ROLE, whatever schema they are in.
ungranted() { # ROLE [DATABASE]
    sql "select c.oid::regclass from pg_class c join pg_namespace n on n.oid = relnamespace
        where relkind in ('r', 'p', 'v', 'm', 'f') and nspname !~ '^pg_' and nspname <> 'information_schema'
          and not exists (select from pg_depend
              where classid = 'pg_class'::regclass and objid = c.oid and deptype = 'e')
          and not (has_schema_privilege('$1', n.oid, 'usage') and has_table_privilege('$1', c.oid, 'select')
              and (relname = 'schema_migrations' or has_table_privilege('$1', c.oid, 'insert')
                  and has_table_privilege('$1', c.oid, 'update') and has_table_privilege('$1', c.oid, 'delete')))
        order by 1" "${2:-mkfa}"
}

compose build --quiet
echo "image size: $(engine image inspect "$MKFA_IMAGE" --format '{{.Size}}') bytes"

if out=$(POSTGRES_PASSWORD='' compose config 2>&1); then
    echo "FAIL no password is accepted"
    exit 1
fi
has "a missing password is refused" "$out" POSTGRES_PASSWORD
if out=$(SERVE_PASSWORD='' compose config 2>&1); then
    echo "FAIL no password for the server is accepted"
    exit 1
fi
has "a missing server password is refused" "$out" SERVE_PASSWORD
if out=$(engine run --rm -e PGHOST=db -e PGUSER=a -e PGPASSWORD=a -e PGDATABASE=a -e SERVE_USER=b \
    "$MKFA_IMAGE" migrate 2>&1); then
    echo "FAIL migrate starts without a password for the server"
    exit 1
fi
has "migrate names the missing password" "$out" 'not set: SERVE_PASSWORD'
if out=$(engine run --rm "$MKFA_IMAGE" 2>&1); then
    echo "FAIL the image starts without configuration"
    exit 1
fi
has "missing configuration is named" "$out" PGHOST

compose up --detach --wait db
db=$(compose ps -q db)
compose up --detach --no-deps server
server=$(compose ps -q server)

eventually "live before migrations" '200 {"status":"ok"}' /livez
eventually "not ready before the role exists" '503 {"status":"database"}' /readyz
has "first migration run applies" "$(compose run --rm migrate 2>&1)" '"applied":[1-9]'
has "second migration run applies nothing" "$(compose run --rm migrate 2>&1)" '"applied":0'
check "every migration is recorded once" "$(find server/migrations -name '*.sql' | wc -l)" \
    "$(sql 'select count(*) from schema_migrations')"
has "PostGIS answers" "$(sql 'select postgis_version()')" '^3\.'
eventually "ready after migrations" '200 {"status":"ok"}' /readyz
sql "delete from schema_migrations where name = '0001-postgis.sql'" >/dev/null # can be applied twice
eventually "not ready with a migration missing" '503 {"status":"migrations"}' /readyz
has "a missing migration applies" "$(compose run --rm migrate 2>&1)" '"applied":[1-9]'
eventually "ready again after migrations" '200 {"status":"ok"}' /readyz

# The role of the server (ADR-1017).
check "the server connects as its own role" mkfa_serve "$(connected)"
check "its password works over the network" mkfa_serve "$(login mkfa_serve "$SERVE_PASSWORD")"
check "a wrong password is refused" 28P01 "$(login mkfa_serve wrong)"
lacks "the server does not know the administrator's password" \
    "$(engine inspect "$server" --format '{{.Config.Env}}')" "${POSTGRES_PASSWORD%%/*}"
check "the role has no attributes" f "$(sql "select rolsuper or rolcreaterole or rolcreatedb or rolreplication
    or rolbypassrls from pg_roles where rolname = 'mkfa_serve'")"
check "the role owns nothing" 0 "$(sql "select count(*) from pg_shdepend
    where refobjid = 'mkfa_serve'::regrole and deptype = 'o'")"
check "the role can create in no schema" '' "$(sql "select nspname from pg_namespace
    where has_schema_privilege('mkfa_serve', oid, 'create')")"
check "the role reads schema_migrations" "$(sql 'select count(*) from schema_migrations')" \
    "$(serve_sql 'select count(*) from schema_migrations')"
refused "write schema_migrations" 'delete from schema_migrations'

cat >"$scratch/9001-later.sql" <<'SQL'
create table later (id serial primary key, place geometry(point, 4326));
create view later_view as select id from later;
SQL
chmod 644 "$scratch/9001-later.sql"
has "a later migration without grants applies" "$(compose run --rm \
    -v "$PWD/$scratch/9001-later.sql:/app/server/migrations/9001-later.sql:ro" migrate 2>&1)" '"applied":1'
check "the role reads and writes the new table" 1 "$(serve_sql "
    insert into later (place) values ('SRID=4326;POINT(0 0)');
    update later set place = null;
    select count(*) from later_view;
    delete from later" | sed -n '/^[0-9]*$/p')"
refused "create a table" 'create table probe (id int)'
refused "create a temporary table" 'create temporary table probe (id int)'
refused "create a schema" 'create schema probe'
refused "alter a table" 'alter table later add column probe int'
refused "drop a table" 'drop table later'
refused "truncate a table" 'truncate later'
refused "alter schema_migrations" 'alter table schema_migrations add column probe int'
refused "drop schema_migrations" 'drop table schema_migrations'
check "every table has its grants" '' "$(ungranted mkfa_serve)"
sql 'create table forgotten (id int)' >/dev/null
check "a table without grants is found" forgotten "$(ungranted mkfa_serve)"
compose run --rm migrate >/dev/null 2>&1
check "the next run grants what was missing" '' "$(ungranted mkfa_serve)"

if out=$(compose run --rm -e SERVE_USER=mkfa migrate 2>&1); then
    echo "FAIL a superuser is accepted as SERVE_USER"
    exit 1
fi
has "a superuser is refused as SERVE_USER" "$out" 'SERVE_USER has role attributes'
check "and keeps its password" mkfa "$(login mkfa "$POSTGRES_PASSWORD")"

# As on a managed host: the administrator is no superuser, but may create roles
# and owns the database, and PostGIS belongs to somebody else.
sql "create role host_admin login createrole password 'host'" >/dev/null
sql 'create database managed owner host_admin' >/dev/null
sql 'create extension postgis' managed >/dev/null
managed() {
    compose run --rm -e PGUSER=host_admin -e PGPASSWORD=host -e PGDATABASE=managed \
        -e SERVE_USER=managed_serve -e SERVE_PASSWORD="$1" migrate 2>&1
}
has "an administrator without superuser migrates" "$(managed one)" '"applied":[1-9]'
has "and changes the password" "$(managed two)" '"applied":0'
check "the old password is refused there" 28P01 "$(login managed_serve one managed)"
check "the new password works there" managed_serve "$(login managed_serve two managed)"
check "every table has its grants there" '' "$(ungranted managed_serve managed)"
check "the role can create nothing there" f "$(sql "select has_schema_privilege('managed_serve', 'public', 'create')
    or has_database_privilege('managed_serve', 'managed', 'create, temporary')" managed)"

check "the service is not root" 1000 "$(engine exec "$server" stat -c %u /proc/1)"
check "the image is not root" 1000:1000 "$(engine image inspect "$MKFA_IMAGE" --format '{{.Config.User}}')"
check "packages/core loads in the image" function "$(engine exec -w /app/server "$server" node -e '
    import("@mkfa/core").then((core) => console.log(typeof core.distance))')"
has "the port is published on loopback only" "$(engine port "$server" 3000)" '^127\.0\.0\.1:[0-9]+$'

# With the 10 s that Docker gives by default a busy disk makes this a crash.
engine stop --timeout 120 "$db" >/dev/null
check "the database stops cleanly" 0 "$(engine inspect "$db" --format '{{.State.ExitCode}}')"
eventually "not ready without the database" '503 {"status":"database"}' /readyz
check "live without the database" '200 {"status":"ok"}' "$(get /livez)"
engine start "$db" >/dev/null
eventually "ready again with the database" '200 {"status":"ok"}' /readyz

post() { # BODY: status and body of a land lookup, from inside the server container
    engine exec "$server" node -e '
        fetch("http://127.0.0.1:3000/land/lookup", { method: "POST", body: process.argv[1],
            headers: { "content-type": "application/json" } })
            .then(async (r) => console.log(r.status, await r.text()))' "$1"
}
# No source covers this point, so none is asked.
check "a land lookup answers" '200 {"sources":[]}' "$(post '{"lat":43.0747,"lon":8.3125}')"
check "a land lookup needs a point" '400 {"error":"Bad Request"}' "$(post '{"lat":43.0747}')"

check "unknown path" '404 {"error":"Not Found"}' "$(get '/nowhere?lat=43.0747&lon=-89.3841')"
engine stop "$server" >/dev/null
check "SIGTERM exits cleanly" 0 "$(engine inspect "$server" --format '{{.State.ExitCode}}')"
logs=$(engine logs "$server" 2>&1)
has "shutdown completes" "$logs" '"msg":"stopped"'
has "requests are logged" "$logs" '"statusCode":404'
lacks "no position in the logs" "$logs" '43\.07|89\.38'
lacks "no token in the logs" "$logs" SECRETTOKEN
lacks "no password in the logs" "$logs" "${POSTGRES_PASSWORD%%/*}"
lacks "every log line is JSON" "$(grep -v '^{.*}$' <<<"$logs" || true)" .

# The whole stack from nothing, the way it is deployed.
compose down --volumes --timeout 10
compose up --detach
server=$(compose ps -q server)
eventually "one command brings up a ready stack" '200 {"status":"ok"}' /readyz

# A changed password, on a database that logs every statement.
db=$(compose ps -q db)
sql "alter system set log_statement = 'all'" >/dev/null
sql 'select pg_reload_conf()' >/dev/null
SERVE_PASSWORD=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')'/@:%'
compose up --detach
server=$(compose ps -q server)
eventually "ready with a changed password" '200 {"status":"ok"}' /readyz
check "the new password works" mkfa_serve "$(login mkfa_serve "$SERVE_PASSWORD")"
check "the old password is refused" 28P01 "$(login mkfa_serve "$first_serve_password")"
logs=$(compose logs --no-color 2>&1)
has "the database logged the change" "$logs" 'alter role mkfa_serve'
lacks "no server password in any log" "$logs" "${SERVE_PASSWORD%%/*}|${first_serve_password%%/*}"
lacks "no password in the image" "$(engine image inspect "$MKFA_IMAGE"; engine history --no-trunc "$MKFA_IMAGE")" \
    "PASSWORD|${SERVE_PASSWORD%%/*}|${first_serve_password%%/*}"

# Signing in (ADR-1014). A stand-in answers at the real host names of the
# providers, with a certificate that only this server trusts.
check "no provider is offered without keys" '200 {"providers":[]}' "$(get /auth/providers)"
hosts='accounts.google.com oauth2.googleapis.com www.googleapis.com www.facebook.com graph.facebook.com github.com api.github.com'
mkdir "$scratch/tls"
engine run --rm --network none --user "$(id -u):$(id -g)" ${ENGINE_RUN[@]+"${ENGINE_RUN[@]}"} \
    -v "$(volume "$PWD/$scratch/tls" /tls)" --entrypoint openssl \
    "$(engine inspect "$db" --format '{{.Config.Image}}')" \
    req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=stand-in \
    -addext "subjectAltName=$(printf 'DNS:%s\n' $hosts | paste -sd,)" \
    -keyout /tls/key.pem -out /tls/cert.pem 2>"$scratch/openssl.log" || { cat "$scratch/openssl.log"; exit 1; }
chmod 644 "$scratch/tls/cert.pem"
cat >"$scratch/stand-in.yaml" <<YAML
services:
  stand-in:
    image: $(scripts/pull-image.sh "$(cat node.ref)")
    command: node /test/auth/stand-in-server.ts
    environment: { NODE_EXTRA_CA_CERTS: /tls/cert.pem }
    volumes: ['$PWD/server/test:/test:ro', '$PWD/$scratch/tls:/tls:ro']
    networks: { default: { aliases: [${hosts// /, }] } }
  server:
    environment: { NODE_EXTRA_CA_CERTS: /tls/cert.pem }
    volumes: ['$PWD/$scratch/tls/cert.pem:/tls/cert.pem:ro']
YAML
export AUTH_BASE_URL=https://api.mkfa.example AUTH_REDIRECTS=example.mkfa:/signed-in
export GOOGLE_CLIENT_ID=google-client GOOGLE_CLIENT_SECRET=GOOGLE-SECRET
export FACEBOOK_CLIENT_ID=facebook-client FACEBOOK_CLIENT_SECRET=FACEBOOK-SECRET
export GITHUB_CLIENT_ID=github-client GITHUB_CLIENT_SECRET=GITHUB-SECRET
compose -f compose.yaml -f "$scratch/stand-in.yaml" up --detach
server=$(compose ps -q server)
stand_in=$(engine ps -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" \
    --filter label=com.docker.compose.service=stand-in)
eventually "ready with sign-in" '200 {"status":"ok"}' /readyz
check "providers with keys are offered" '200 {"providers":["google","facebook","github"]}' "$(get /auth/providers)"
expected='one code, collected five times at once: 201 400 400 400 400
linking: 204
account: {"providers":["github","google"]}
both providers, unlinked at once: 204 409
a new person, five times at once: 201 201 201 201 201'
check "signing in through the stand-in" "$expected" "$(engine exec "$stand_in" node /test/auth/stack-sign-in.ts leave)"
check "two accounts, of which one has five sessions" '2 2 6 0' "$(sql "select (select count(*) from accounts),
    (select count(*) from identities), (select count(*) from sessions),
    (select count(*) from sign_in_flows)" | tr '|' ' ')"
sql 'delete from accounts' >/dev/null
check "signing in again and deleting the accounts" "$expected
deleting both accounts: 204 204" "$(engine exec "$stand_in" node /test/auth/stack-sign-in.ts)"
check "nothing of the accounts is left" '0 0 0' "$(sql "select (select count(*) from accounts),
    (select count(*) from identities), (select count(*) from sessions)" | tr '|' ' ')"
logs=$(engine logs "$server" 2>&1)
has "sign-in requests are logged by route" "$logs" '"route":"/auth/callback/:provider"'
lacks "no code, token, name or secret in the logs" "$logs" 'CODE-|ACCESS-|NAME|EMAIL|SECRET|-client|code=|state='

# Recordings (ADR-1043). Server and database are killed in the middle of an upload.
recordings() { engine exec "$stand_in" node /test/recordings/stack-recordings.ts "$1"; }
# After a crash Postgres syncs its data directory before the recovery that is tested here. File by
# file, which is the default, that took over a minute on a busy disk; in one call a few seconds.
sql "alter system set recovery_init_sync_method = 'syncfs'" >/dev/null
recordings begin >"$scratch/begin.log" 2>&1 &
begin=$!
for _ in $(seq 60); do
    ! grep -q sent "$scratch/begin.log" || break
    sleep 1
done
engine kill "$db" "$server" >/dev/null
wait "$begin" || { cat "$scratch/begin.log"; exit 1; }
check "an upload runs until the crash" '20 pieces sent' "$(cat "$scratch/begin.log")"
engine start "$db" "$server" >/dev/null
database_accepts "the database recovers from the crash" 180
eventually "ready after the crash" '200 {"status":"ok"}' /readyz
check "the upload continues" 'missing after the crash: 24 from 20
not visible yet: 404
last piece, five times at once: 200 200 200 200 200
changes: 1 cursor: 1
12 hours in 44 pieces come back the same: true' "$(recordings finish)"
check "uploads, deletions and a cursor at once" 'one upload, begun five times at once: 200 200 200 200 200
both pieces at once, completed by: 1
followed while written: 41 right: true
nothing heard twice: true
deleted while completed: 410 410 410 410 410' "$(recordings races)"
check "deleted recordings leave no pieces" 0 "$(sql 'select count(*) from recording_pieces
    join recordings on key = recording_key where deleted')"
check "accounts go while they upload" 'account deleted: 204 uploads failed otherwise: 0
afterwards: 401
account deleted: 204 uploads failed otherwise: 0
afterwards: 401' "$(recordings leave)"
check "nothing of the recordings is left" '0 0' "$(sql "select (select count(*) from recordings),
    (select count(*) from recording_pieces)" | tr '|' ' ')"
logs=$(engine logs "$server" 2>&1; engine logs "$db" 2>&1)
has "recordings are logged by route" "$logs" '"route":"/recordings/:id/pieces/:position"'
check "no position or time in the logs of server and database" 'true false' \
    "$(engine exec -i "$stand_in" node /test/recordings/stack-recordings.ts traces <<<"$logs")"
lacks "no id of a recording in them" "$logs" '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'
unset AUTH_BASE_URL AUTH_REDIRECTS GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET FACEBOOK_CLIENT_ID \
    FACEBOOK_CLIENT_SECRET GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET

# A volume from before ADR-1017: the superuser mkfa owns everything and is the only role.
compose down --volumes --remove-orphans --timeout 10
compose up --detach --wait db
db=$(compose ps -q db)
sql "create table schema_migrations (
        name text primary key, checksum text not null, applied_at timestamptz not null default now());
    insert into schema_migrations (name, checksum)
        values ('0001-postgis.sql', '$(sha256sum server/migrations/0001-postgis.sql | cut -d' ' -f1)');
    create table kept (id int);
    insert into kept values (17)" >/dev/null
compose up --detach
server=$(compose ps -q server)
eventually "an older volume upgrades with the same command" '200 {"status":"ok"}' /readyz
check "the server connects as its own role there" mkfa_serve "$(connected)"
check "and reads what was there" 17 "$(serve_sql 'select id from kept')"
