# RailLock · Train radar and seat reservations

Track a timetable across **8,411 stations and 12,352 train services**, plan a journey, then inspect the PostgreSQL transactions behind a seat reservation. RailLock combines a zoomable SVG map, a React and TypeScript client, and a C++20 booking engine.

![RailLock radar and selected Mumbai Tejas Rajdhani service](docs/images/home.png)

[Watch the vector map](docs/RailLock-Zoom.mp4) · [Earlier booking walkthrough](docs/RailLock-demo.mp4) · [Data and attribution](network/README.md) · [Engineering](docs/ENGINEERING.md) · [Benchmarks](docs/MEASUREMENTS.md)

**Simulation only.** The timetable is a fixed 20 December 2026 TrainRadar snapshot. Train positions are interpolated. All inventory, reservations and payments are fictional. RailLock does not connect to railway ticketing or live location systems.

## Windows quick start

Extract the whole archive. For an instant browser-only preview, open **RailLock-Vector.html** in Chrome or Edge. It models bookings in this tab and lets you inspect archived benchmark reports. Reloading clears preview bookings.

**Map controls.** Roll the wheel or pinch directly over the map to zoom around the pointer. Drag to pan. The top button on the right expands the map and **Esc** brings the panels back. **Centre train** moves to the selected service and **All India** resets the view. With the map focused you can use the arrow keys, **+**, **−** and **Home**. Click a station name for its departures or a train for its timetable.

For the full application, start Docker Desktop with Linux containers and double-click **Start-RailLock.cmd**. Leave the window open during the initial build. The launcher checks both the page and database readiness through the web proxy before opening the browser. Use **Stop-RailLock.cmd** to stop this stack while retaining the volumes.

The loopback address works only on the PC where these services are running. This launcher has been inspected but has not been executed on Windows.

The Radar edition uses a separate Compose project and volumes. Stop any old RailLock stack first to release ports 3000 and 8080. Old reservations stay in the old volume. The first Docker build downloads dependencies and needs internet access. The HTML version requires only a modern desktop browser.

## Manual startup

Install Docker Desktop with Linux containers. In PowerShell or a terminal, change into the extracted RailLock folder and run

```powershell
docker compose up --build
```

Open [localhost:3000](http://localhost:3000). The default local stack binds its published ports to loopback and generates a database password on first boot. The PostgreSQL volume retains bookings. No paid service or API key is required. Do not publish the local operator configuration to the internet.

For native development, Windows troubleshooting, optional Redis, a second API process and hosting instructions, see the [runbook](docs/RUNBOOK.md).

## A three-minute tour

1. Open **Train radar**. Click a train to inspect it. Use the right-side controls to focus the route, centre the train or show the whole network. Pause, scrub the clock, adjust speed and switch journey days.
2. Press **Ctrl K**. Search for **Panipat** and select the station chip to see departures. Choose **Plan from here** and type **Kurukshetra**. Select a train, choose an available origin date and click **Book seats**. The selected segment follows you into the coach.
3. Hold a free seat, simulate payment, then inspect the same seat in **Inventory**. A second journey can reuse it from the station where the first traveller leaves. Try the seven-stop illustration under **How it works**.
4. With the full stack, open **Simulation lab**. Run **The Last Seat** or compare different allocation strategies. **Benchmarks** lets you inspect session results and export reports. The standalone HTML includes archived trials.
5. In **Failure lab**, try a duplicate callback. Check the payment count and compare it with the transaction feed in **Control room**.

![Observed single-seat race](docs/images/last-seat.png)

## Protecting inventory

Number stops from New Delhi (0) to Amritsar (6). A passenger from New Delhi to Ambala consumes legs [0,3). A passenger from Ambala to Amritsar can occupy [3,6) on the same seat. A journey [1,4) conflicts with both. The engine tests a vector of 64-bit occupancy words before it tries a plan.

PostgreSQL makes the final decision. The allocation table has this partial exclusion constraint.

```sql
EXCLUDE USING gist (
  run WITH =,
  seat WITH =,
  span WITH &&
) WHERE (active)
```

A hold and a confirmation occupy the same protected row. The expiry path closes the hold and deactivates the range before reuse. The ordinary booking path locks a dated run. The lab can compare optimistic revision checks and exclusion-only insertion on isolated services. The [engineering notes](docs/ENGINEERING.md) explain scoring, transaction order, retries, state transitions, fairness, the relational model and index choices.

![Journey-specific seat matrix](docs/images/inventory.png)

## Architecture

```mermaid
flowchart TD
  UI[React and TypeScript] -->|HTTP| API[Drogon API]
  API --> Hold[Booking and settlement]
  API --> Lab[Bounded simulation workers]
  Lab --> Hold
  Hold --> Plan[Seat allocator]
  Hold --> DB[(PostgreSQL)]
  API --> Cache[Optional station cache]
  Worker[Expiry and reconciliation] --> DB
  DB --> Events[Outbox and durable feed]
  Events -->|WebSocket invalidation| UI
```

| Component | Implementation |
| --- | --- |
| Native service | C++20, Drogon 1.9.0, Trantor 1.5.20, libpqxx 7.10.0, JsonCpp 1.9.6 |
| Data | PostgreSQL 17.12, btree_gist, pgcrypto, optional hiredis 1.2.0 with Redis 8.0.2 or MyRedis 2.0.0 |
| Client | React 19.2.4, TypeScript 5.9.3, Vite 7.3.1, Tailwind CSS 4.2.1 |
| Interactions | Framer Motion 12.23.26, TanStack Query 5.90.21, ECharts 6.0.0, original SVG artwork |
| Verification | CMake 3.31.6, GCC 14.2, GoogleTest Debian 1.16.0-1, Vitest 4.0.18, Playwright 1.58.2, k6 1.2.3 |

These are the versions used during development. npm dependencies are locked. Container builds follow the configured Debian and image release lines, so package patch versions can change. There is no extra client state library. Query state, component state and session storage cover the current workflows.

## Historical benchmark results

These are **local scheduled database operations**, with ten worker threads, full-route demand and a 100% synthetic payment success setting. The internal generator uses the actual C++ allocator and PostgreSQL transactions. It does not open a network connection per attempt.

| Attempts | Seats | Confirmed | Rejected | Attempts/s | p95 ms | Violations |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 100 | 100 | 0 | 34.34 | 1,072.05 | 0 |
| 1,000 | 100 | 100 | 900 | 73.13 | 392.36 | 0 |
| 10,000 | 100 | 100 | 9,900 | 99.94 | 252.03 | 0 |
| 1,000 | 1 | 1 | 999 | 553.01 | 41.00 | 0 |

The last row used exclusion-only allocation. The first three used pessimistic locking. Rejections are often cheaper than successful payments. The measured throughput varies with the outcome mix. A separate k6 run made 115 HTTP requests across 100 iterations and passed 112 checks.

**A useful failure.** An early race produced database deadlocks. The interrupted run is included alongside five repeat runs after the insertion fix. In a different 20-seat workload, optimistic and exclusion-only policies still exhausted six retry budgets each. First fit, best fit and fragmentation-aware allocation tied at 115 accepted out of 250 on the serial mixed workload. See the [measurement report](docs/MEASUREMENTS.md) and [raw data](benchmarks/results) for the full context.

![Live simulation report from PostgreSQL](docs/images/simulator.png)

## API and verification

See the [OpenAPI document](docs/openapi.yaml) and [request examples](docs/API.md). The local API is [localhost:8080/api/v1](http://localhost:8080/api/v1/readiness). Prometheus can scrape [the metrics endpoint](http://localhost:8080/metrics).

```powershell
docker compose config -q
docker compose run --rm -e RAIL_TEST=yes api /srv/postgres_tests
docker compose --profile load run --rm load
```

For the full suite and benchmark reproduction, follow the [runbook](docs/RUNBOOK.md). The [verification checklist](docs/VERIFICATION.md) distinguishes completed tests from deployment work. For project discussion, see the [interview guide and résumé bullets](INTERVIEW.md).

## Scope and next experiments

- The app uses guest bearer sessions, fictional passengers, simulated payments and a versioned timetable. Never enter real passenger details. This independent educational project has no affiliation with Indian Railways, CRIS, NISG or IRCTC.
- The service prioritises a clear transaction boundary. A run-level lock limits write parallelism. A next experiment would compare ordered seat locks while monitoring group fairness and p99.
- Group proximity is a heuristic. Large groups can wait indefinitely. The queue intentionally skips incompatible requests without resetting their timestamps.
- Native components were built and exercised. Docker Compose configuration was validated separately. Container startup, hosted deployment and CI have not been observed in this environment.
- A public service needs proper account management, retention policies, narrower database roles, ingress controls and more representative performance tests.

## Credits

RailLock source is available under the [MIT license](LICENSE). Railway data comes from [TrainRadar by Sarthak Aggarwal](https://github.com/CodeSarthak/trainradar). © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via Geofabrik. The railway databases are distributed under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Timetable inputs include the pjay-in archive under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and regional timetables. See [sources, changes and limitations](network/README.md).
