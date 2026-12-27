#!/bin/sh
# Runs in the container before each command: an API token in the login
# directory, if the owner of the account has put one there, is used instead of
# the OAuth login. It is read here, not passed on the command line of the engine,
# so that it does not show in the list of processes of the host.
#
# Usage (in the container): ./token.sh CMD...
set -eu
if [ -f "$HOME/api-token" ]; then
    CLOUDFLARE_API_TOKEN=$(tr -d '[:space:]' <"$HOME/api-token")
    export CLOUDFLARE_API_TOKEN
fi
exec "$@"
