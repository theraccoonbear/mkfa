# ADR-1128: The scripts use docker or podman, and relabel the checkout under SELinux

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

ADR-0004 asks for nothing on the development host beyond a container engine, and every script called `docker`. A Fedora host with only podman 5.8.9 (rootless) and SELinux enforcing could not run `make` (#128): there is no `docker`, and with podman in its place the container could not read or write the checkout, whose files carry the label `user_home_t`, which confined containers (`container_t`) may not use. The merge rule needs `make` and `make test` on the exact head, locally as well as in CI.

## Decision

**One helper chooses the engine.** `scripts/engine.sh`, sourced by every script that runs containers, uses `docker` when it is on `PATH` and `podman` otherwise; `MKFA_ENGINE` overrides the choice. CI runners have docker, so CI runs as before.

**Under SELinux the checkout is relabeled, not unconfined.** When `getenforce` exists and prints `Enforcing`, bind mounts of the checkout or a directory in it get the option `z`: the engine gives the files the shared label `container_file_t`, which containers may use, and SELinux keeps confining the container. `z` rather than `Z`, because the dev, Android and test containers can use the checkout at the same time, and a private label would lock the others out. The relabeling changes the labels of the checkout on the host and they stay changed; the host's own tools are unconfined and do not mind. Only the checkout is mounted this way, never a directory around it.

**`--security-opt label=disable` only on request.** It leaves the labels alone but runs the container without SELinux confinement, while npm runs the install scripts of packages in it. `MKFA_LABEL=disable` selects it instead of relabeling, for hosts where relabeling is unwanted.

**Files belong to the caller.** Rootless podman maps the caller to root in the container, and the uid given with `--user` to one of the caller's subordinate uids. Without `--userns=keep-id` a container started with `--user $(id -u):$(id -g)` could not create a file in `build/` (`touch: cannot touch '…/build/nokeep': Permission denied`); with it, `node_modules` and `build/home` belong to the caller. The helper adds it for podman when the caller is not root.

**A file to judge comes on stdin.** `scripts/judge-gpx.sh` takes files from anywhere; a mount would relabel them, so the file is passed on stdin and only the checkout is mounted, read-only.

**`scripts/compose.sh` still needs docker.** Its compose container uses the engine's socket. Under SELinux a confined container may not connect to podman's user socket (`permission denied while trying to connect to the docker API`), so the script stops with a message when the engine is not docker, and so does `make stack-test`. Follow-up: #129.

## Consequences

- `make` and `make test` pass on a podman host with SELinux enforcing, checked on Fedora with podman 5.8.9; the first run relabels the checkout.
- ADR-0004's "nothing beyond Docker" becomes docker or podman.
- `scripts/engine-test.sh` checks the choice of engine, the relabeling and the options with stand-ins, without the engines of the host.
- Android builds with podman are not checked yet; `--group-add` of the group of `/dev/kvm` for the emulator may need `keep-groups` under rootless podman.
