# mkfa

A route tracker for iOS and Android with land-ownership lookup. Early development: nothing to install yet.

Needs Docker, make and git.

```sh
git config core.hooksPath tools/git-hooks   # once per clone
make                                        # typecheck, lint, format check
make test                                   # script tests, then unit tests
```

## Backend

```sh
cp .env.example .env               # then set POSTGRES_PASSWORD
scripts/compose.sh up --build      # PostGIS, migrations, the server on 127.0.0.1:3000
curl localhost:3000/readyz
make stack-test                    # builds the image and tests the real stack
```

`scripts/compose.sh` runs `docker compose` from a pinned container; an installed compose plugin works as well. To deploy, run the same stack with `up --build --detach` behind a proxy that terminates TLS. After an update, that command also applies new migrations.

The image has the commands `serve` (default), `migrate` and `healthcheck [PATH]`, and reads:

| Variable | |
|---|---|
| `PGHOST`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` | Required; `PGPORT` and `PGSSLMODE` are optional |
| `HOST`, `PORT` | Listening address, default `0.0.0.0` and `3000` |
| `LOG_LEVEL` | Default `info` |
| `LAND_SOURCES` | Default `pad-us`; read [ADR-1008](docs/adr/1008-land-sources.md) before adding `wi-parcels` |
| `TRUSTED_PROXIES` | Addresses or CIDR ranges of the proxy in front, as the server sees them. Without it all clients behind a proxy share one rate limit |

What is known about a point:

```sh
curl localhost:3000/land/lookup --json '{"lat": 38.7, "lon": -109.55}'
```

Each source answers `match`, `unknown` (which does not mean private) or `failed`.

MIT licensed; see [LICENSE](LICENSE). Map and land data keep their own terms.

See [CONTEXT.md](CONTEXT.md) for the map and milestones, [CLAUDE.md](CLAUDE.md) for how work is done.
