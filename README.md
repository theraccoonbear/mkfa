<p align="center"><img src="assets/brand/illustrations/project-banner.svg" alt="mkfa banner: the app icon beside the lowercase wordmark on dark contour lines" width="640"></p>

# mkfa

[![CI status on main](https://github.com/theraccoonbear/mkfa/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/theraccoonbear/mkfa/actions/workflows/ci.yml) [![Release workflow status (latest Android build)](https://github.com/theraccoonbear/mkfa/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/theraccoonbear/mkfa/actions/workflows/release.yml) [![Pages workflow status (browser build deployment)](https://github.com/theraccoonbear/mkfa/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/theraccoonbear/mkfa/actions/workflows/pages.yml)

A route tracker for iOS and Android with land-ownership lookup. Early development.

The name stands for Mapper with Key Facilitated Ablation. KFA, the clean-up of the GPS track, keeps implausible fixes out of the drawn route and the statistics, or puts estimates in their place; the stored fixes never change ([ADR-1166](docs/adr/1166-the-clean-up-is-named-kfa.md)).

- **Android:** [the latest build](https://github.com/theraccoonbear/mkfa/releases/latest), replaced after every green CI run of `main` ([ADR-1106](docs/adr/1106-latest-android-build-as-a-release.md)). Update by installing over the app; uninstalling deletes the recordings unless Android is told to keep the app's data
- **Browser:** <https://theraccoonbear.github.io/mkfa/>

Needs docker or podman, make and git. The scripts use docker when it is installed, podman otherwise, or the one in `MKFA_ENGINE`. With SELinux enforcing they relabel the checkout for containers (`z`), which changes its labels on the host; `MKFA_LABEL=disable` runs the containers unconfined instead ([ADR-1128](docs/adr/1128-docker-or-podman.md)). `scripts/compose.sh` and `make stack-test` still need docker (#129).

```sh
git config core.hooksPath tools/git-hooks   # once per clone
make                                        # typecheck, lint, format check
make test                                   # script tests, then unit tests
make apk                                    # build/apk/mkfa-release.apk, signed with the debug key
make recorder-test                          # feeds the app a track on an emulator; needs KVM
```

The first `make apk` builds the Android toolchain image (3.3 GB). Install the APK with `adb install -r build/apk/mkfa-release.apk`, or copy it to an arm64 phone and open it.

For live reload, install `make apk VARIANT=debug` and start Metro on the same network (with podman: `podman run --userns=keep-id`, and `-v "$PWD:$PWD:z"` under SELinux):

```sh
docker run --rm -it --init --network=host --user "$(id -u):$(id -g)" -v "$PWD:$PWD" -w "$PWD/apps/mobile" \
    -e HOME="$PWD/build/home" "$(cat node.ref)" npx expo start --dev-client
```

## iOS simulator

There is no iPhone build yet. Each CI run has the app for the simulator of an Apple silicon Mac in the artifact `mkfa-ios-simulator`, and a screenshot in `mkfa-ios-screenshot` ([ADR-1006](docs/adr/1006-ios-simulator-build-on-a-macos-runner.md)). Unzip the artifact and the archive in it, then, with a simulator running:

```sh
xcrun simctl install booted mkfa.app
xcrun simctl launch booted io.github.theraccoonbear.mkfa
```

With the Xcode version of `tools/ios/versions.env`, a Mac can also build and check it:

```sh
scripts/ios.sh scripts/ios-build.sh
scripts/ios.sh scripts/ios-smoke.sh build/ios/mkfa-simulator.zip
```

## Browser build

The app for the browser. It records while the page is open and the screen on, and keeps the recordings in the browser ([ADR-1059](docs/adr/1059-recording-in-the-browser.md)). `main` is live at <https://theraccoonbear.github.io/mkfa/>; each pull request from a branch of this repository gets a preview, linked in a comment ([ADR-1010](docs/adr/1010-web-previews-on-github-pages.md)).

```sh
make web        # build/web, to be served under /mkfa/; MKFA_WEB_BASE=/other changes the path
make web-test   # builds it and checks it in a headless browser; screenshots in build/web-test*.png
```

To run it locally with live reload, on <http://localhost:8081> (with podman as for Metro above):

```sh
docker run --rm -it --init -p 127.0.0.1:8081:8081 --user "$(id -u):$(id -g)" -v "$PWD:$PWD" -w "$PWD" \
    -e HOME="$PWD/build/home" "$(cat node.ref)" npm run web -w @mkfa/mobile
```

## Backend

```sh
cp .env.example .env               # then set both passwords
scripts/compose.sh up --build      # PostGIS, migrations, the server on 127.0.0.1:3000
curl localhost:3000/readyz
make stack-test                    # builds the image and tests the real stack
```

`scripts/compose.sh` runs `docker compose` from a pinned container; an installed compose plugin works as well. To deploy, run the same stack with `up --build --detach` behind a proxy that terminates TLS. After an update, that command also applies new migrations. Run it again after changing `SERVE_PASSWORD` to change the password of the server's database role. A `.env` from before that role existed needs `SERVE_PASSWORD` added first.

The image has the commands `serve` (default), `migrate` and `healthcheck [PATH]`, and reads:

| Variable | |
|---|---|
| `PGHOST`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` | Required; `PGPORT` and `PGSSLMODE` are optional |
| `SERVE_USER`, `SERVE_PASSWORD` | Required by `migrate`: the role `serve` connects as, which `migrate` creates and updates ([ADR-1017](docs/adr/1017-serve-has-its-own-database-role.md)) |
| `HOST`, `PORT` | Listening address, default `0.0.0.0` and `3000` |
| `LOG_LEVEL` | Default `info` |
| `LAND_SOURCES` | Default `pad-us,wi-parcels,mn-metro-parcels,mn-statewide-parcels`, which are all there are ([ADR-1008](docs/adr/1008-land-sources.md), [ADR-1019](docs/adr/1019-minnesota-parcels.md), [ADR-1133](docs/adr/1133-minnesota-statewide-parcels.md)) |
| `TRUSTED_PROXIES` | Addresses or CIDR ranges of the proxy in front, as the server sees them. Without it all clients behind a proxy share one rate limit |
| `AUTH_BASE_URL`, `AUTH_REDIRECTS` | Required once a provider has keys: the public origin of the server, and the exact URLs of the app and the web build that a sign-in may return to |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and the same for `FACEBOOK` and `GITHUB` | Optional; a provider with both is offered for signing in ([ADR-1014](docs/adr/1014-sign-in-with-providers.md)) |

What is known about a point:

```sh
curl localhost:3000/land/lookup --json '{"lat": 38.7, "lon": -109.55}'
```

Each source answers `match`, `unknown` (which does not mean private) or `failed`.

Signing in: register `AUTH_BASE_URL/auth/callback/google` (or `facebook`, `github`) as the redirect URL at the provider and set its keys. `GET /auth/providers` lists what is offered. A proxy in front should not log query strings under `/auth`.

Recordings of a signed-in account are uploaded and downloaded under `/recordings` ([ADR-1043](docs/adr/1043-upload-and-download-of-recordings.md)).

MIT licensed; see [LICENSE](LICENSE). Map and land data keep their own terms.

See [CONTEXT.md](CONTEXT.md) for the map and milestones, [CLAUDE.md](CLAUDE.md) for how work is done.
