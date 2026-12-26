#!/usr/bin/env bash
# Tests of trial.sh and container.sh with stand-ins for docker and make on PATH.
# The docker of the test logs each step and fails the ones in $STUB_FAILS.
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
chmod +x "$T/bin/docker" "$T/bin/make"
export PATH="$T/bin:$PATH" STUB_LOG="$T/log" XDG_CONFIG_HOME="$T/config"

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

[ "$fail" -eq 0 ]
