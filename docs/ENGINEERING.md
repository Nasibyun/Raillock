# How RailLock decides who gets the seat

## Boundaries

```mermaid
flowchart TD
    UI[React client] -->|JSON and session token| API[Drogon handlers]
    API -->|station metadata| Cache[Optional RESP2 cache]
    Cache -->|miss or error| PG[(PostgreSQL)]
    API --> Service[Booking transaction]
    Lab[Isolated workload workers] --> Service
    Service --> Score[Segment masks and scoring]
    Service --> PG
    PG --> Relay[Outbox relay]
    Relay --> Feed[Durable public event feed]
    Relay -->|WebSocket invalidation| UI
    Expiry[Expiry and settlement worker] --> PG
```

The server is a modular monolith. Each process has eight Drogon I/O threads and a pool capped at 16 leased connections. The simulator has at most 12 workers. libpqxx calls are synchronous, so slow SQL occupies an HTTP thread. Moving the handlers to a bounded executor would isolate network responsiveness from database latency. Reuse of a libpqxx connection is exclusive for the whole transaction. Pool wait is capped at three seconds. Connection timeout is set by the deployment.

## Data relationships

```mermaid
erDiagram
  ROUTES ||--|{ ROUTE_STOPS : orders
  STATIONS ||--o{ ROUTE_STOPS : serves
  ROUTES ||--o{ TRAINS : carries
  TRAINS ||--o{ RUNS : schedules
  SIMULATIONS o|--|{ RUNS : isolates
  RUNS ||--|{ RUN_SEATS : offers
  COACHES ||--|{ SEATS : contains
  SEATS ||--o{ RUN_SEATS : appears
  RUN_SEATS ||--o{ ALLOCATIONS : supplies
  USERS ||--o{ BOOKINGS : owns
  RUNS ||--o{ BOOKINGS : receives
  BOOKINGS ||--|{ PASSENGERS : names
  BOOKINGS ||--o{ ALLOCATIONS : consumes
  BOOKINGS ||--o| HOLDS : expires
  BOOKINGS ||--o| WAITLIST : queues
  BOOKINGS ||--o{ PAYMENTS : settles
  BOOKINGS ||--|{ AUDIT : records
  AUDIT ||--|| OUTBOX : enqueues
  AUDIT ||--o| FEED : publishes
  USERS ||--o{ IDEMPOTENCY : scopes
```

Each route with N calls defines N−1 indexed legs. Loops may revisit a station at different indices. See [radar data and playback](../network/README.md) for the import and calendar model. A dated service owns a set of physical seats. A nullable simulation ID isolates lab runs, with NULLS NOT DISTINCT preventing duplicate ordinary services for the same train and date. All three fictional trains use the same route and reusable coach templates. The dynamic mask works for longer routes. The service validation, seed and visualisation intentionally specialise to this corridor.

## Why two travellers fit

If A takes seat 21 for [0,3) and B takes it for [3,6), the two masks occupy bits {0,1,2} and {3,4,5}. Intersection is empty. C asking for [1,4) intersects both. The SQL equivalent compares half-open int4range values with the overlap operator. Occupancy has one source of truth, the active allocation rows. Rebuilding masks on each transaction avoids a second mutable representation.

For S seats, A active rows and M legs, rebuilding costs proportional to rows and the words touched by each span, plus database lookup and ordering. Membership tests touch at most ceil(M/64) words per seat. For this corridor one word suffices. A 64-bit end boundary uses a zero right shift. The implementation never shifts by 64.

The single-passenger policy scores the enclosing free gap. Let d be the trip length, L and R the lengths left and right after insertion, and G = L + d + R.

| Policy | Cost minimised | Reason |
| --- | --- | --- |
| First fit | 0 with ascending ID tie break | Deterministic, quick |
| Best fit | L + R | Pack the tightest compatible gap |
| Fragmentation aware | G² − L² − R² | Preserve the sum of squared free lengths |

Squaring values rewards long unbroken stretches. The loss includes 2LR, penalising a split. This heuristic assumes future long journeys matter. It has no knowledge of future demand. When only short journeys arrive, the extra scoring work can yield no extra admissions. Utilisation is occupied seat-legs divided by total seat-legs. Fragmentation is the sum over seats of max(0, free runs − 1). A fully occupied seat has zero gaps, so interpret the two quantities together.

The first policy scans eligible seats in O(S ceil(M/64)). The gap policies may scan O(SM) legs. A group is atomic. Every eligible anchor is tried unless the caller pins one. For a given anchor each seat adds the base cost above, 20 for a preference mismatch, 100 for a different coach and three per seat-number step. The anchor is mandatory. Take the cheapest companions, then the cheapest whole plan. These weights live in Request. The worst case is O(S² M log S) because the stable sort recomputes costs, with O(S) auxiliary storage beyond masks. Nearby numbers are a proxy for proximity. Group size is capped at six and there is one shared preference. No partial assignment or guarantee of physical adjacency.

## Locking and reservation

```mermaid
sequenceDiagram
    participant A as Guest A
    participant B as Guest B
    participant S as Service
    participant P as PostgreSQL
    A->>S: Hold with key K
    S->>P: Begin, claim K, lock run
    B->>S: Hold same seat with key J
    S->>P: Claim J, wait for run
    S->>P: Expire, choose, insert range and hold
    P-->>A: Commit through service
    P-->>S: Second run lock granted
    S->>P: Read active intervals again
    P-->>B: Reject or queue through service
    A->>S: Simulated payment with new key
    S->>P: Lock run, check deadline, settle and commit
```

Normal bookings use READ COMMITTED. After locking the run, a subsequent statement sees newly committed inventory. The run is locked before existing bookings, and allocation rows are inserted in ascending seat order. A coarse lock serialises even independent seats. It simplifies expiry, fairness and atomic groups. Parallelism is available across services and in isolated contention modes.

All modes retain the partial GiST exclusion on (run =, seat =, span overlaps) WHERE active. There is no volatile time predicate. Optimistic mode reads a revision before planning and conditionally increments it. Exclusion mode relies on the database at insert time. A speculative insert with ON CONFLICT DO NOTHING returns no seat when it loses. The transaction rolls back and replans, including any earlier inserts in a group. Conflicts, deadlocks, serialization failures and lock timeouts get at most five retries after the first attempt, with exponential delay and random jitter. Statement timeout is six seconds and lock timeout is 1.5 seconds per statement. Failed connections and ambiguous commits are not blindly retried. A client can resubmit the same idempotency key.

One early contention run exposed a deadlock cycle with plain simultaneous GiST inserts. Its interrupted report is retained. The revised path lets PostgreSQL back out a speculative insert. The database constraint still rejects an overlapping raw SQL write. Five regression reports record the observed behaviour. A bounded retry budget can still be exhausted.

## Lifecycle and timing

```mermaid
stateDiagram-v2
    [*] --> CREATED
    CREATED --> HELD
    CREATED --> WAITLISTED
    WAITLISTED --> HELD
    WAITLISTED --> CANCELLED
    HELD --> PAYMENT_PENDING
    HELD --> EXPIRED
    HELD --> CANCELLED
    PAYMENT_PENDING --> EXPIRED
    PAYMENT_PENDING --> FAILED
    PAYMENT_PENDING --> CANCELLED
    PAYMENT_PENDING --> CONFIRMED
    CONFIRMED --> REFUND_PENDING
    REFUND_PENDING --> REFUNDED
```

A database trigger checks the transition table and appends immutable audit rows and outbox IDs. The state changes for immediate payment or refund commit together. No transaction sleeps waiting for payment. A delayed settlement persists a due time. A worker claims due runs in ID order with SKIP LOCKED every 500 ms. Interactive reservations also clean up lazily while holding the run. A hold may still appear occupied for one worker interval. The server checks PostgreSQL clock_timestamp() after the run lock. Only a strictly future deadline permits payment. A callback received at the exact deadline loses. Late attempts are recorded without resurrecting an allocation.

The queue is FIFO within a run. On release the service scans oldest first and requires the whole journey and group to fit, including any required seat. A skipped entry keeps its original position. Strict FIFO across incompatible journeys wastes seats. This policy preserves priority whenever a request becomes feasible but cannot bound waiting time for large groups. Promotion creates a new 120-second hold. The queue position counts earlier waiting requests on that run. A simulation can end before its last offers expire. Its report is a snapshot at completion.

The session ID and idempotency key identify the mutation. The internally stored JSONB covers both body and path. Reuse with changed input is rejected. A second request racing on the same unique key waits for commit and replays the recorded snapshot. A fresh GET returns the current booking. Session issuance itself creates a new token and is exempt. A separate partial unique index limits successful payments to one per booking even across different callback keys.

## Events and recovery

The outbox and audit event are committed together. The relay adds a durable feed row keyed by event ID and marks delivery in one database transaction. A failed attempt can be redelivered. Repeated inserts have no additional effect. The relay publishes a lossy WebSocket invalidation on its own process. A different instance may receive no socket message. Periodic snapshot reads fill that gap. The public feed omits passenger aliases and tokens.

The failure lab uses isolated service rows and savepoints. It demonstrates withdrawal of an uncommitted hold, duplicated approval, forced due time, delayed expiry and replay after delivery rollback. The process test goes further by killing its own API, restarting it, stopping its own temporary PostgreSQL cluster and reconnecting. A disconnected client should reread its booking before assuming failure.

## Index and query notes

| Index | Read or invariant |
| --- | --- |
| run_seats primary key and composite foreign keys | Dated inventory enumeration and referential integrity |
| Unique train/date/simulation | One ordinary schedule identity and isolated labs |
| Active GiST exclusion | Last line of defence for overlapping journeys and interval lookups |
| active_run | Enumerate active ranges by run and seat |
| owner_history, run_history | Latest personal tickets and per-service history |
| due_holds, settle_due | Worker scans restricted to open holds and pending payments |
| one_success, one_pending, one_refund | Payment state uniqueness per booking |
| audit_by_booking, undelivered, feed primary key | Trace transitions, claim work and deduplicate |
| one_active_sim | At most one queued, running or stopping experiment across instances |
| idempotency primary key | Cross-process mutation replay |

See [the queries](../database/queries/plans.sql) and [observed plans](../database/queries/observed.txt). On this dataset the interval-only query used a bitmap scan of the GiST index. A point lookup used an index-only scan with one heap fetch. Larger tables and visibility-map changes can produce different plans.

## Optional MyRedis

Inspected Nasibyun/myRedis version 2.0.0 via its CMake file, networking server and client, RESP parser, command handler, database, persistence and server main. The nonblocking select loop supports RESP2 requests alongside its native framing. GET, SET key value EX seconds and AUTH are sufficient here. Reads handle expiry lazily and the server also runs periodic cleanup. Snapshots use CRC32. The per-connection sandbox isolates data, so the cache test used the normal shared server. Authentication failures, error replies, invalid JSON and connection failure fall back to a database read. We did not change the upstream project.

The optional adapter uses hiredis with a short socket timeout and thread-local connections. It caches the station directory for 60 seconds. The console bundles a matching timetable and track snapshot for map playback. Ordinary inventory, payments, locks and worker state never pass through the cache. The cache test measures repeated API reads of one key and therefore gives an optimistic hit rate.

## Growth path

Measure the queue for each service before splitting locks. Try versioned per-seat allocation and deterministic group locking for heavily contended services. Keep a database exclusion guard. Move synchronous calls out of HTTP I/O threads. Partition old experiments, budget audit storage and record per-query and lock telemetry. A public service also needs real identities, revocation, retention, edge throttling, separate database roles, operational alerting and tested restore procedures.
