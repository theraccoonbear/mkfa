# mkfa

A route tracker for iOS and Android with land-ownership lookup. Early development: nothing to install yet.

Needs Docker, make and git.

```sh
git config core.hooksPath tools/git-hooks   # once per clone
make                                        # typecheck, lint, format check
make test                                   # script tests, then unit tests
```

MIT licensed; see [LICENSE](LICENSE). Map and land data keep their own terms.

See [CONTEXT.md](CONTEXT.md) for the map and milestones, [CLAUDE.md](CLAUDE.md) for how work is done.
