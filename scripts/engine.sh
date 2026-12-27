# shellcheck shell=bash
# The container engine for the scripts that run containers, and what their bind
# mounts of the checkout need (ADR-1128). Sourced, not run. Uses only builtins
# besides the engine and getenforce, so that tests can stub everything.
#
# Sets ENGINE (docker, or podman when there is no docker) and ENGINE_RUN (options
# for every `run`), and defines engine (runs ENGINE) and volume (the argument of -v).
#   MKFA_ENGINE=docker|podman  use this engine instead of the one found
#   MKFA_LABEL=disable         with SELinux enforcing, run containers unconfined
#                              (--security-opt label=disable) instead of relabeling
#                              the checkout; this weakens the protection of the host
if [ -n "${MKFA_ENGINE:-}" ]; then
    ENGINE=$MKFA_ENGINE
elif command -v docker >/dev/null 2>&1; then
    ENGINE=docker
elif command -v podman >/dev/null 2>&1; then
    ENGINE=podman
else
    echo "${0##*/}: needs docker or podman" >&2
    exit 1
fi
ENGINE_RUN=()
# Rootless podman maps the caller to root in the container; keep-id maps it to
# its own uid, so that files written to the checkout belong to the caller.
if [ "$ENGINE" = podman ] && [ "$EUID" != 0 ]; then ENGINE_RUN+=(--userns=keep-id); fi
ENGINE_RELABEL=
if command -v getenforce >/dev/null 2>&1 && [ "$(getenforce)" = Enforcing ]; then
    case ${MKFA_LABEL:-} in
    '') ENGINE_RELABEL=z ;; # shared, so that concurrent containers can use the checkout
    disable) ENGINE_RUN+=(--security-opt label=disable) ;;
    *)
        echo "${0##*/}: MKFA_LABEL is empty or disable, not $MKFA_LABEL" >&2
        exit 2
        ;;
    esac
fi

engine() { "$ENGINE" "$@"; }

# volume SRC DST [ro]: the argument of -v that mounts SRC, which is in the
# checkout, at DST; relabeled for containers when SELinux is enforcing.
volume() {
    local options=${3:-}
    [ -z "$ENGINE_RELABEL" ] || options=${options:+$options,}$ENGINE_RELABEL
    echo "$1:$2${options:+:$options}"
}
