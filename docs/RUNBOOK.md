# Run and verify RailLock

## Windows with VS Code

Install Docker Desktop with Linux containers, open the extracted **RailLock** folder in VS Code and start PowerShell there. The folder contains docker-compose.yml. Docker Desktop must be running.

```powershell
docker compose config -q
docker compose up --build
```

Open [the console](http://localhost:3000). The first build downloads packages and compiles the native server. PostgreSQL creates its schema and loads 14 service dates on first boot. In a second terminal run the following.

```powershell
docker compose ps
Invoke-RestMethod http://localhost:8080/api/v1/readiness
docker compose run --rm -e RAIL_TEST=yes api /srv/postgres_tests
docker compose logs --tail 80 api
```

Use a disposable local database for test commands. The regression suite creates extra isolated runs. To exercise the HTTP interface from k6, use the following on a disposable stack. This particular script makes real holds and cancellations on the last fictional service. The browser simulation lab uses separate run IDs.

```powershell
docker compose --profile load run --rm load
```

To stop services and preserve data use `docker compose down`. Keep both the records and credentials volumes. Removing only the credentials volume will break access to existing data. The credentials container generates a random password at first boot. Only the database and API mount it. Docker owners can read it, so use an external secret manager on a shared host.

The Radar seed uses PostgreSQL COPY through psql. Run it once on a fresh database. A calendar function refreshes departure dates automatically. The Compose name raillock-radar isolates older volumes. To regenerate the web data and database seed, follow the [network notes](../network/README.md).

If a dependency fails to build, inspect `docker compose logs db api web` and confirm ports 3000 and 8080 are free. Compose runs migrations only on a new data volume. For a future migration, back up first, then apply the new numbered file exactly once. Do not replay the initial schema on an existing database.

## Build the offline preview

With Node.js 24, npm and Python 3.11+ installed, run these commands from the repository root.

```sh
cd frontend
npm ci
npm run build
npm run offline
```

Open the generated `RailLock-Vector.html` in the repository root with Chrome or Edge. The file works without a server. Bookings reset when you reload the page, and benchmarks use archived results. Git ignores this local build.

## Native development on Debian 13 or WSL

Use Node 24 with npm, git, Python 3.11+ and the following packages. Run PostgreSQL as a regular user. The development database below uses a private local Unix socket and no TCP listener.

```bash
sudo apt-get update
sudo apt-get install -y g++ cmake ninja-build libdrogon-dev libjsoncpp-dev libgtest-dev \
  libpqxx-dev libpq-dev uuid-dev libssl-dev zlib1g-dev libhiredis-dev \
  postgresql-17 postgresql-client-17
export PATH="/usr/lib/postgresql/17/bin:$PATH"
export PGDATA="$HOME/.raillock-pg" PGDATABASE=postgres
export PGHOST="$PGDATA"
initdb -D "$PGDATA" -A trust -E UTF8 --no-locale
pg_ctl -o "-k $PGDATA -h ''" -D "$PGDATA" -l "$PGDATA/server.log" start
psql -v ON_ERROR_STOP=1 -f database/migrations/001_core.sql -f database/seeds/001_demo.sql
export DATABASE_URL="host=$PGHOST dbname=postgres connect_timeout=3"
export RAIL_LOCAL=true
cmake -S backend -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build --parallel 2
ctest --test-dir build --output-on-failure
RAIL_TEST=yes build/postgres_tests
build/raillock
```

On subsequent starts omit initdb and the schema command. Use `pg_ctl -D "$PGDATA" stop` to stop this development cluster. The API binds loopback by default. To run a second server for integration tests, start `PORT=8081 build/raillock` in another shell with the same DATABASE_URL and RAIL_LOCAL. For the browser use a new terminal.

```bash
cd frontend
npm ci
npm test
npm run build
npm run dev -- --host 127.0.0.1
```

Vite forwards REST and WebSocket requests to 127.0.0.1:8080. Open [the Vite app](http://127.0.0.1:5173). In another shell, run the following from the project root.

```bash
python3 scripts/integration.py
cd frontend
npx playwright install --with-deps chromium
npm run e2e
```

Use a fresh seeded database so the test seat is free. The integration suite uses a lab fixture and a non-fixture service. Run python3 scripts/radar_test.py after integration.py to exercise long routes and multi-train capacity. Both require local operator mode. Set CHROMIUM to an existing browser executable to skip the browser download. With Compose instead, run `docker compose run -d --name rail-second -p 127.0.0.1:8081:8080 api` before the HTTP test and `docker rm -f rail-second` afterwards. The native Python test runner needs no third-party Python modules.

## Benchmarks and failure tests

```bash
python3 benchmarks/run.py
python3 benchmarks/repeat.py
build/allocator_bench
k6 run benchmarks/k6/hold.js
psql -v ON_ERROR_STOP=1 -f database/queries/guards.sql
psql -f database/queries/plans.sql
python3 scripts/recovery.py build/raillock
```

Run only one simulation driver at a time. The first two commands overwrite results of the same names. Copy the original results first if you want to compare. The recovery script creates and stops its own temporary PostgreSQL cluster on local port 55631 and a child API on 8092. It requires PostgreSQL 17 binaries on PATH and a regular user. It never stops the configured service.

For sanitizers, use separate builds. Instrumenting system libraries or running under a restricted process tracer may require a dedicated Linux runner.

```bash
cmake -S backend -B build/asan -G Ninja -DSANITIZE=ON
cmake --build build/asan --target unit -j2
ctest --test-dir build/asan --output-on-failure
cmake -S backend -B build/tsan -G Ninja -DTSAN=ON
cmake --build build/tsan --target postgres_tests -j2
RAIL_TEST=yes build/tsan/postgres_tests
```

## Cache experiments

The default is no cache. To enable the optional local Redis service in PowerShell, set `$env:RAIL_CACHE="redis"` and run `docker compose --profile cache up --build`. Use `Remove-Item Env:RAIL_CACHE` in that shell to restore the default before the next launch. For MyRedis, run your own shared-mode 2.0.0 instance with network access limited to RailLock. Set RAIL_CACHE=myredis, CACHE_HOST and CACHE_PORT. The native service also accepts CACHE_PASSWORD. Compose does not forward that variable by default. Use a private override or secret injector when needed.

For a direct comparison, start Redis on loopback port 6381 and [MyRedis](https://github.com/Nasibyun/myRedis) 2.0.0 on loopback 6382 with empty caches and no password in a private test environment. Leave 6399 unused for the failure case. Run these processes in separate shells. Do not use the MyRedis sandbox flag.

```bash
redis-server --bind 127.0.0.1 --port 6381 --save ""
myredis-server 6382
python3 benchmarks/cache.py build/raillock
```

The benchmark starts an API on 8091 per mode. The same DATABASE_URL must be exported. The common adapter uses plaintext RESP2. Use a private network or a local TLS proxy for a managed service that requires encryption. Never send secrets over public plaintext TCP.

## Vercel browser demo

Import `frontend` with the Vite preset. Leave access to files outside the root directory enabled for the archived benchmark results. The checked-in [Vercel settings](../frontend/vercel.json) generate a browser-only site in `dist/browser`. This build has no server credentials and makes no booking API calls. **Demo mode** indicates that seat availability and reservations are local to the open tab. Reloading resets them.

To check this exact build locally, install the frontend dependencies, Python Playwright and Chromium. From the repository root, run

```sh
cd frontend
npm run build
python3 -X utf8 offline/build.py --hosted
cd ..
python3 scripts/offline_check.py --hosted
```

## Restricted deployment

1. Provision PostgreSQL 17 with permission to install btree_gist and pgcrypto. Apply the schema and seed as a migration owner. Create a separate runtime role with only the required table and sequence permissions. Protect audit rows from modification. Use TLS and the provider CA.
2. Build the backend Dockerfile with the backend directory as build context. Use an always-on Linux container host. Supply DATABASE_URL through its secret store, RAIL_BIND=0.0.0.0 and the assigned PORT. Set RAIL_LOCAL=false. Use /api/v1/readiness as the health probe. Keep /metrics private.
3. Leave RAIL_ADMIN unset for a read-only lab. For a trusted operator set a random secret on the server and inject X-Operator only at an authenticated reverse proxy. Never put this secret in a public build. Restricted mode caps runs at 100 attempts, four workers and 100 arrivals per second when paced. Set RAIL_SIMULATIONS=off to block new experiments. Stop any current run separately. The failure endpoint requires local mode.
4. For a backend-connected Vercel project, replace the browser demo settings in `frontend/vercel.json` with the rewrite configuration below. Use Vite, `npm ci`, `npm run build` and `dist`. Route /api/v1/* through a same-origin HTTPS reverse proxy to the container. A project-specific rewrite example is below. Replace the example host before using it. If WebSocket upgrades are unavailable, the client still polls snapshots. Use an upgrade-capable gateway for push delivery. Never expose the Compose development API publicly.
5. Before a public launch add edge throttling and access control, quotas for sessions and data retention, backup and restore drills, per-user authentication and scoped permissions. The demo uses anonymous bearer sessions stored in browser storage, with no login recovery, expiration or revocation UI. The in-process rate limiter sees the proxy's IP and resets on restart. Treat all passenger entries as synthetic.

```json
{
  "rewrites": [
    { "source": "/api/v1/:path*", "destination": "https://api.example.invalid/api/v1/:path*" }
  ]
}
```

The supplied nginx configuration serves the frontend and supports REST and WebSocket proxying on one host. Native deployment and managed hosting are separate options.
