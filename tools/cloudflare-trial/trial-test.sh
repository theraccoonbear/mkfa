#!/usr/bin/env bash
# Tests of trial.sh, container.sh, login.sh and token.sh with stand-ins for
# docker, make and getenforce (SELinux enforcing) on PATH. The docker of the test
# logs each step and fails the ones in $STUB_FAILS. Nothing contacts Cloudflare.
set -uo pipefail

HERE=$(cd "$(dirname "$0")" && pwd -P)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin"
cat >"$T/bin/docker" <<'STUB'
#!/usr/bin/env bash
[ "$1" = run ] || exit 0
echo "$*" >>"$STUB_LOG"
step=${!#}
[ "$step" != "${STUB_INTERRUPTS:-}" ] || kill -INT "$PPID"
[[ " ${STUB_FAILS:-} " != *" $step "* ]]
STUB
printf '#!/bin/sh\n' >"$T/bin/make"
printf '#!/bin/sh\necho Enforcing\n' >"$T/bin/getenforce"
chmod +x "$T/bin/docker" "$T/bin/make" "$T/bin/getenforce"
export PATH="$T/bin:$PATH" STUB_LOG="$T/log" XDG_CONFIG_HOME="$T/config" MKFA_ENGINE=docker
unset MKFA_LABEL MKFA_LOGIN_PORT CLOUDFLARE_API_TOKEN

fail=0
check() {
    if [ "$2" -eq 0 ]; then echo "ok   $1"; else echo "FAIL $1"; fail=$((fail + 1)); fi
}
status() { : >"$STUB_LOG"; "$HERE/trial.sh" "$@" >"$T/out" 2>&1; echo $?; }
steps() { sed -n 's/.* node trial.ts //p' "$STUB_LOG" | tr '\n' ' '; }

[ "$(status)" = 2 ] && [ ! -s "$STUB_LOG" ]; check "no command is a usage error" $?
for step in deploy measure remove; do
    [ "$(status "$step")" = 0 ] && [ "$(steps)" = "$step " ]; check "$step runs alone" $?
done
[ "$(status all)" = 0 ] && [ "$(steps)" = "deploy measure remove " ]; check "all runs the three in turn" $?
[ "$(STUB_FAILS=measure status all)" = 1 ] && [ "$(steps)" = "deploy measure remove " ]
check "all removes after a failed measurement, and fails" $?
[ "$(STUB_FAILS=deploy status all)" = 1 ] && [ "$(steps)" = "deploy remove " ]
check "all removes after a failed deployment, and fails" $?
[ "$(STUB_INTERRUPTS=measure status all)" = 130 ] && [ "$(steps)" = "deploy measure remove " ]
check "all removes after an interruption" $?
[ "$(STUB_FAILS=remove status all)" = 1 ] && grep -q "NOT REMOVED" "$T/out"
check "all says when the Worker is still there" $?
[ "$(status dry-run)" = 0 ] && ! grep -q "$XDG_CONFIG_HOME" "$STUB_LOG" && grep -q -- "--network=none" "$STUB_LOG"
check "the dry run has neither the login nor a network" $?
[ "$(status measure)" = 0 ] && [ "$(stat -c %a "$XDG_CONFIG_HOME/mkfa-cloudflare")" = 700 ]
check "only this user can read the login" $?
[ "$(status measure)" = 0 ] && grep -q -- "-v $XDG_CONFIG_HOME/mkfa-cloudflare:/login:Z " "$STUB_LOG"
check "under SELinux the login gets a label private to the container" $?
[ "$(status measure)" = 0 ] && ! grep -q -- " -p " "$STUB_LOG" && grep -q " ./token.sh node trial.ts measure$" "$STUB_LOG"
check "the trial publishes no port and reads a token through token.sh" $?

login() { : >"$STUB_LOG"; "$HERE/login.sh" "$@" >"$T/out" 2>&1; echo $?; }
[ "$(login)" = 0 ] && ! grep -q -- " -p " "$STUB_LOG" &&
    grep -q " ./token.sh timeout 600 node_modules/.bin/wrangler login --browser=false --device$" "$STUB_LOG"
check "the login uses the device flow and publishes no port" $?
[ "$(login --callback)" = 0 ] && grep -q -- " -p 127.0.0.1:8976:8976 " "$STUB_LOG" &&
    grep -q "/wrangler login --browser=false --callback-host=0.0.0.0 --callback-port=8976$" "$STUB_LOG" &&
    [ "$(grep -o -- " -p " "$STUB_LOG" | wc -l)" = 1 ]
check "the callback login publishes only its port, only on 127.0.0.1" $?
[ "$(login --other)" = 2 ] && [ ! -s "$STUB_LOG" ]
check "another login option is a usage error" $?

mkdir -p "$T/home"
token() { HOME="$T/home" "$HERE/token.sh" sh -c 'echo "${CLOUDFLARE_API_TOKEN-unset}"'; }
[ "$(token)" = unset ]
check "without a token file the OAuth login is used" $?
printf 'made-up-token\n' >"$T/home/api-token"
[ "$(token)" = made-up-token ]
check "a token file in the login directory becomes CLOUDFLARE_API_TOKEN" $?

[ "$fail" -eq 0 ]
