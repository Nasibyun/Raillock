# Evidence and limitations

These are historical measurements from the original seven-stop test fixture. The radar edition expands the dataset and changes the seat provisioning path. Rerun the workloads before comparing performance.


Measured on 30 December 2026 in one shared Linux workspace. The machine exposed nine logical CPUs, AMD EPYC 9V74, Linux 6.18.64 and Debian 13 user space. PostgreSQL 17.12 used 128 MB shared buffers. The release build used GCC 14.2, C++20 and a 16-lease pool per process. Two API processes shared one database. A single process claimed each experiment. Native processes communicated over loopback. No dedicated CPU allocation, distributed load generator or warm-up interval was used.

## Capacity and contention

Each row is a separate experiment. Full-route trips, first-fit seating, immediate success, no cancellations, one train. The rush series used 100 seats across four coaches with ten workers and seed 2027. The one-seat case used ten workers and seed 27. Starts were unpaced. Time includes controller sampling through the completion snapshot, so the 100 ms polling interval particularly affects small workloads. The final invariant query runs separately.

| Attempts | Seats | Confirmed | Capacity rejects | Elapsed s | Attempts/s | p50 ms | p95 ms | p99 ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 100 | 100 | 0 | 2.91 | 34.34 | 182.87 | 1072.05 | 1127.92 |
| 1,000 | 100 | 100 | 900 | 13.67 | 73.13 | 98.17 | 392.36 | 802.04 |
| 10,000 | 100 | 100 | 9,900 | 100.06 | 99.94 | 88.57 | 252.03 | 406.53 |
| 1,000 | 1 | 1 | 999 | 1.81 | 553.01 | 9.74 | 41.00 | 102.07 |

All four reports show zero errors, zero exhausted retries and zero detected invariant violations. In the 10,000-attempt run, the process used 42.37% of one CPU on average and its process-lifetime peak RSS was 25,304 KiB. This excludes PostgreSQL. Its summed run-lock query duration was 884,427 ms across concurrent workers. That includes round trips and execution. It is not a direct server-side lock-wait measurement. The CPU figure can exceed 100% across threads. Active connection count is a sample of active PostgreSQL sessions in the current database.

The higher aggregate attempt rate at 10,000 reflects a large share of cheap sold-out checks. At saturation a rejection does not create passengers, a payment or audit history. The observed successful booking rate for that run was about one per second over the entire workload. The 100-attempt and 10,000-attempt figures answer different questions. Do not interpret the fastest row as a capacity claim.

## Locking modes

Eight workers, 100 attempts for 20 seats, seed 27. Each mode retained the same database exclusion constraint. All ended with 20 active allocations, zero unexpected errors and zero detected violations.

| Mode | Capacity rejects | Conflicts | Exhausted | Attempts/s | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pessimistic | 80 | 0 | 0 | 88.01 | 222.02 |
| Optimistic | 74 | 73 | 6 | 92.14 | 473.81 |
| Exclusion only | 74 | 74 | 6 | 149.35 | 382.58 |

A conflict counts a failed transaction attempt. A retry starts a new transaction. Exhaustion is a distinct final outcome. Conflicts can exceed the count of user requests. The pessimistic path paid the cost of waiting but avoided retry exhaustion here. The ordinary booking API uses it for that reason and for the simpler waitlist semantics.

### Failure that changed the implementation

An earlier eight-worker race using plain inserts hit a cycle of concurrent exclusion checks. After a stop request, 53 attempts had finished, including one success, 35 exhausted budgets and 17 errors. There were no overlapping allocations. The raw [interrupted report](../benchmarks/results/before-fix-interrupted.json) is retained deliberately. The final implementation uses speculative insertion, checks the returned seat and adds more jitter. Five repeat experiments of 100 attempts with eight workers each reported one winner, 99 capacity rejections, seven conflicts, zero exhausted retries and zero errors. This is evidence for the tested conditions, not a proof of progress under every workload.

## Algorithms

Single worker, identical 250-request mixed stream, 40 seats, two coaches, seed 2027, pessimistic mode. Each strategy confirmed 115 requests (46%), rejected 135 (54%), filled 220 of 240 legs (91.67%) and finished with no extra free gaps. The p95 whole-attempt durations were 21.35 ms for first fit, 25.95 ms for best fit and 24.13 ms for fragmentation-aware allocation.

The [separate allocator benchmark](../benchmarks/results/allocation.csv) measures only the choose call, excluding the database, mask update and HTTP. At seed 27 all policies accepted 100 of 180. First fit left two extra gaps and took 601 ns p95. Best fit and fragmentation-aware left zero with 1,272 and 1,342 ns respectively. Timings of such short operations are sensitive to clock granularity and host scheduling. These are individual observations, not statistically significant rankings.

## HTTP and cache

The [k6 run](../benchmarks/results/k6.json) used eight virtual users for 100 iterations on a disposable service. Each winner cancelled immediately. Twelve holds were created and released, 88 requests were rejected for inventory, and all 112 checks passed. There were 115 HTTP requests including setup and cancellations, with zero HTTP failures. This run was collected before the speculative-insert change on the ordinary pessimistic path. It is a separate end-to-end workload.

Each [cache test](../benchmarks/results/cache.json) made 150 sequential local HTTP requests for the station list, one key and a persistent client connection. The adapter uses a 60-second TTL.

| Mode | Hits | Fallbacks on error | p50 ms | p95 ms |
| --- | ---: | ---: | ---: | ---: |
| Direct PostgreSQL | 0 | 0 | 1.728 | 9.201 |
| Redis 8.0.2 | 149 | 0 | 0.274 | 0.904 |
| MyRedis 2.0.0 | 149 | 0 | 0.617 | 7.150 |
| Cache port unavailable | 0 | 150 | 1.977 | 11.391 |

The cache measurement used the same adapter and database before the allocation change. All responses included seven stations. The unavailable-port check exercised a refused loopback connection, which fails faster than a remote network timeout.

## Reproduction and report semantics

See [the runbook](RUNBOOK.md) for commands. The JSON files include exact configuration, dates and timings. Read `completed` against `submitted`. The final snapshot uses the nearest-rank percentile across all completed requests. Durations include the connection lease, transaction work and bounded retries. They omit scheduled waiting and browser/network overhead in the internal workloads. `transactionMs` sums client-observed transaction durations, including acquisition. The UI retains the last 150 completions and separately records the first successful request. Timeline order is completion order. Later expirations are not folded into an old report.

For failure-oriented workloads, initial response categories and subsequent lifecycle observations use different clocks. Refunded requests and duplicates have their own buckets. Promotions and expirations may refer to requests originally counted as waiting or pending. The lab forces delayed payments to five seconds and holds to one second, then samples expiry after a short grace period. The input seed reproduces requested journeys. Scheduling and race winners can still differ.
