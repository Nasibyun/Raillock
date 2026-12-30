# Radar verification

Tested on 30 December 2026 with a fresh local PostgreSQL 17 database, two native C++ servers and Chromium. The walkthrough is a shortened screen recording of the app. All passenger details and payments are fictional.

| Check | Result |
| --- | --- |
| Input data | The Git blob hashes for both binary inputs matched the pinned upstream commit. The import retained 8,411 stations and 12,352 service numbers. |
| Fresh install | The schema and seed loaded via psql. There were 146,234 dated rows in this 14-day window, including 42 fixture runs. |
| Seat boundaries | Service 13031 has 118 calls. The same seat could be held on [0,64) and [64,117). The overlapping [63,65) request was rejected. The API rejected an out-of-bounds destination. |
| Engine | The native unit suite and five PostgreSQL tests passed. SQL state and overlap guards passed. A two-instance HTTP test exercised contention, replay, waitlists, expiry and faults. Recovery tests checked process restart and database outage. |
| Simulation | A 12-train mixed test accounted for 556 seat legs with no reported errors or invariant violations. A staggered expiry test reused one seat three times. The original check assumed a 24-request batch would always finish within the one-second TTL. The revised test compares all delayed holds with expirations and verifies zero remaining allocations. |
| Client | TypeScript and the Vite production build passed. Ten Vitest cases and six Playwright flows passed in the vector build. The radar suite covered the station board, saved services, overnight playback, Panipat to Kurukshetra route handoff and switching trains. |
| Offline file | Chromium loaded the standalone HTML with networking disabled. The long-route test held, confirmed, refunded, inspected 117 columns and opened the mobile views with no external requests. |
| Deployment | Docker Compose configuration validated. No Windows session or Docker daemon was available. The CMD launchers, container images and CI remain unverified. |

See [vector map test output](verification/vector.txt) and [earlier radar test output](verification/radar.txt). The web bundle includes the timetable and track data so the app needs no tile server or API key. Vite warns about bundle size. The main script is about 10.1 MB uncompressed and 3.6 MB with gzip. The static HTML is larger because it embeds reporting libraries, data and fonts.

## Reproducing the vector checks

The client tests cover zoom anchoring, track detail, interpolation at three scheduled stops, station selection and a simulated 4× trackpad gesture at 1920 × 879. The browser test verifies that the map scale changes while page magnification stays at 1×. The separate offline check also tests map expansion, escape, reset and navigation at 390 × 844. The production build was exercised against a native API server with PostgreSQL. The geometry and timetable are fixed snapshots. These checks measure the application’s behaviour, not actual railway movements.

Run `npm test` from `frontend`. With the API running and the built frontend served on port 5173, use `npm run e2e` in the same directory. Run `python scripts/offline_check.py` from the project root with Python Playwright and Chromium installed.

## Original corridor verification

The original tests and performance reports below describe the smaller benchmark fixture before the radar expansion. Use these figures as historical measurements only. The radar edition reuses the same allocator and database state machine. Measure it on your target hardware before claiming comparable throughput.

| Phase | Implementation and evidence |
| --- | --- |
| 1 · Foundation | Built C++20 with CMake and Ninja. Loaded PostgreSQL schema and seed on a fresh cluster. The seed created 42 runs and 3,024 run-seat rows. |
| 2 · Correctness | GoogleTest compared the dynamic masks against a boolean reference over 40,000 seeded queries. A 16-way database race, adjacent ranges and atomic group rejection passed. Direct SQL tests rejected an overlap, an invalid transition and an audit deletion. |
| 3 · Lifecycle | Tested expiration, deadline equality, failed payment, duplicate approval, repeated cancellation, waitlist promotion, timeout reconciliation and rollback. Two API processes independently handled competing calls. |
| 4 · Demonstration | Ran the one-seat experiment with 1,000 scheduled attempts. The final report records one active allocation, 999 rejections and zero detected violations. The matrix and timeline were exercised in Chromium. |
| 5 · Interface | Built the Vite production bundle and type-checked TypeScript. Three Vitest tests and four Playwright tests passed. The browser suite covers navigation, mobile widths, alternate theme, booking, payment, refund, simulation, download, recovery and an offline API. |
| 6 · Measurement | Executed 100, 1,000 and 10,000 attempt workloads, three concurrency strategies, three allocators, five regression races, a CPU-only benchmark, query plans and a k6 HTTP run. Retained the interrupted development experiment. |
| 7 · Advanced | Built the upstream MyRedis server separately. Measured Redis, MyRedis, no cache and unavailable cache. Exercised a process restart, temporary PostgreSQL outage and five transaction-level faults. Read the Prometheus endpoint. |
| 8 · Packaging | Rebuilt after the conflict fix, reran database and HTTP tests, repeated the benchmark set and rechecked the browser flows. Validated Compose with both optional profiles. |

## What the tests establish

The three GoogleTest unit cases and five PostgreSQL cases passed. The HTTP script uses two processes and 32 contending requests against one seat. It also checks errors for unauthorized ownership, conflicting idempotency keys and invalid stations. A final SQL scan of the local run checker returned no nonzero counts. The invariant query is a diagnostic. Referential constraints and the exclusion constraint supply the database guarantees.

The sanitizer run covered the allocator unit tests with AddressSanitizer and UndefinedBehaviorSanitizer. LeakSanitizer could not operate under the process tracer, so the successful run disabled leak detection. The ThreadSanitizer build option is supplied and was not run.

## What remains unverified

- Docker Compose 2.26.1 accepted the configuration. This host did not provide a Docker engine, so the images and complete Compose startup were not tested. The build and live service tests were native on Linux.
- Windows Docker Desktop, deployed Vercel routing, managed PostgreSQL and GitHub Actions were not executed. No hosted deployment or upstream repository change was made.
- The k6 workload used the local API directly. It did not pass through the nginx image. No distributed load test, paid service or real payment gateway was used.
- The bundle build warns about the lazy-loaded ECharts chunk exceeding 500 kB before compression. The chart is loaded only for reports.
- Session creation is anonymous. Multi-instance WebSocket fan-out relies on polling for missed updates. There is no durable user notification inbox, hard starvation bound, automated experiment retention or arbitrary route editor. The alias form models a group through one lead traveller.
- Stop is cooperative. A crash during an experiment leaves a partial report, and stale experiments are marked as errors. Normal pending payments recover independently of the workload driver.

## Highest-value next work

1. Measure server-side wait events and per-query execution time with PostgreSQL instrumentation. The present lock timing includes the round trip.
2. Compare run locks with deterministic per-seat locking. Include multi-seat groups and queue delay in the objective, alongside throughput and p99.
3. Isolate synchronous database work from HTTP threads, add per-user admission controls and expire anonymous sessions. Establish retention rules for historical data.
4. Add a clean Docker integration runner and repeated benchmarks on a controlled host with fixed resource limits, ingress traffic and deliberate process interruptions.

The reference reports live in [benchmarks/results](../benchmarks/results). The [measurement notes](MEASUREMENTS.md) explain each denominator.
