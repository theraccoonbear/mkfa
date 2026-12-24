# mkfa

A route tracker for iOS and Android with land-ownership lookup. Early development: nothing to install yet.

Needs Docker, make and git.

```sh
git config core.hooksPath tools/git-hooks   # once per clone
make                                        # typecheck, lint, format check
make test                                   # script tests, then unit tests
make apk                                    # build/apk/mkfa-release.apk, signed with the debug key
```

The first `make apk` builds the Android toolchain image (3.3 GB). Install the APK with `adb install -r build/apk/mkfa-release.apk`, or copy it to an arm64 phone and open it.

For live reload, install `make apk VARIANT=debug` and start Metro on the same network:

```sh
docker run --rm -it --init --network=host --user "$(id -u):$(id -g)" -v "$PWD:$PWD" -w "$PWD/apps/mobile" \
    -e HOME="$PWD/build/home" "$(cat node.ref)" npx expo start --dev-client
```

See [CONTEXT.md](CONTEXT.md) for the map and milestones, [CLAUDE.md](CLAUDE.md) for how work is done.
