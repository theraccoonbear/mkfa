#!/usr/bin/env bash
# Integration test of the backend image and compose.yaml: builds the real image
# and runs the stack under its own project name, image tag and host port, then
# removes all of it.
#
# Usage: scripts/stack-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE_PROJECT_NAME=mkfa-test-$$-$(date +%s)
MKFA_IMAGE=$COMPOSE_PROJECT_NAME
MKFA_PORT=0 # any free port
POSTGRES_PASSWORD=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')'/@:%' # must survive unescaped
LOG_LEVEL=info
export COMPOSE_PROJECT_NAME MKFA_IMAGE MKFA_PORT POSTGRES_PASSWORD LOG_LEVEL

compose() { scripts/compose.sh "$@"; }

cleanup() {
    status=$?
    trap - EXIT
    if [ "$status" -ne 0 ]; then
        echo "stack-test: FAILED; container logs:" >&2
        compose logs --no-color --tail 60 >&2 || true
    fi
    compose down --volumes --remove-orphans --timeout 10 >/dev/null 2>&1 || status=1
    docker image rm "$MKFA_IMAGE" >/dev/null 2>&1 || true
    left=$(docker ps -aq --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME")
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
    docker exec "$server" node -e '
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
sql() { docker exec "$db" psql -U mkfa -d mkfa -Atc "$1"; }

for wait in 0 10 30 60; do
    sleep "$wait"
    if compose pull --quiet db; then break; fi
done
compose build --quiet
echo "image size: $(docker image inspect "$MKFA_IMAGE" --format '{{.Size}}') bytes"

if out=$(POSTGRES_PASSWORD='' compose config 2>&1); then
    echo "FAIL no password is accepted"
    exit 1
fi
has "a missing password is refused" "$out" POSTGRES_PASSWORD
if out=$(docker run --rm "$MKFA_IMAGE" 2>&1); then
    echo "FAIL the image starts without configuration"
    exit 1
fi
has "missing configuration is named" "$out" PGHOST

compose up --detach --wait db
db=$(compose ps -q db)
compose up --detach --no-deps server
server=$(compose ps -q server)

eventually "live before migrations" '200 {"status":"ok"}' /livez
eventually "not ready before migrations" '503 {"status":"migrations"}' /readyz
has "first migration run applies" "$(compose run --rm migrate 2>&1)" '"applied":[1-9]'
has "second migration run applies nothing" "$(compose run --rm migrate 2>&1)" '"applied":0'
check "every migration is recorded once" "$(find server/migrations -name '*.sql' | wc -l)" \
    "$(sql 'select count(*) from schema_migrations')"
has "PostGIS answers" "$(sql 'select postgis_version()')" '^3\.'
eventually "ready after migrations" '200 {"status":"ok"}' /readyz

check "the service is not root" 1000 "$(docker exec "$server" stat -c %u /proc/1)"
check "the image is not root" 1000:1000 "$(docker image inspect "$MKFA_IMAGE" --format '{{.Config.User}}')"
check "packages/core loads in the image" function "$(docker exec -w /app/server "$server" node -e '
    import("@mkfa/core").then((core) => console.log(typeof core.distance))')"
has "the port is published on loopback only" "$(docker port "$server" 3000)" '^127\.0\.0\.1:[0-9]+$'

docker stop "$db" >/dev/null
eventually "not ready without the database" '503 {"status":"database"}' /readyz
check "live without the database" '200 {"status":"ok"}' "$(get /livez)"
docker start "$db" >/dev/null
eventually "ready again with the database" '200 {"status":"ok"}' /readyz

post() { # BODY: status and body of a land lookup, from inside the server container
    docker exec "$server" node -e '
        fetch("http://127.0.0.1:3000/land/lookup", { method: "POST", body: process.argv[1],
            headers: { "content-type": "application/json" } })
            .then(async (r) => console.log(r.status, await r.text()))' "$1"
}
# No source covers this point, so none is asked.
check "a land lookup answers" '200 {"sources":[]}' "$(post '{"lat":43.0747,"lon":8.3125}')"
check "a land lookup needs a point" '400 {"error":"Bad Request"}' "$(post '{"lat":43.0747}')"

check "unknown path" '404 {"error":"Not Found"}' "$(get '/nowhere?lat=43.0747&lon=-89.3841')"
docker stop "$server" >/dev/null
check "SIGTERM exits cleanly" 0 "$(docker inspect "$server" --format '{{.State.ExitCode}}')"
logs=$(docker logs "$server" 2>&1)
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
