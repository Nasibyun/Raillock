# RailLock interview guide

Use these as rehearsal notes. Explain the implementation in your own words. Describe the environment and workload whenever you cite a result.

## 30 seconds

RailLock is my C++20 railway reservation engine. A seat can serve several passengers on one train if their journeys do not overlap. I represent each journey as a half-open interval, use bitmasks to choose seats and protect every active allocation with a PostgreSQL exclusion constraint. The project includes an interactive contention lab. In a local test with 10,000 scheduled attempts for 100 full-route seats, 100 reservations committed, 9,900 were rejected for capacity and the invariant checker found zero violations.

## Two minutes

Suppose I book seat 21 from New Delhi to Ambala. You can take the same seat from Ambala to Amritsar. A third request from Panipat to Ludhiana intersects both of us. A single available-or-booked flag cannot express that distinction.

I index stops from zero and represent journeys as half-open ranges. The allocator rebuilds masks from the active rows for one dated run. It can choose the first compatible seat, pack the tightest gap or preserve longer gaps using a squared-length cost. Every strategy passes through the same database boundary.

I accept a hold in one transaction and process the simulated payment separately. A normal write locks the run before deciding what is free. A GiST exclusion constraint protects the allocation even if competing processes read stale data. A successful mutation stores its response under a guest-scoped idempotency key. A background worker settles delayed payments, expires abandoned holds and promotes compatible waitlist entries.

One experiment exposed an important difference between correctness and progress. Plain simultaneous inserts into the exclusion index could wait on each other long enough to exhaust retries. No overlap occurred, but users still saw errors. I changed the write to a speculative insert, checked whether a row was returned and replanned the entire group after a conflict. Five repeat races each produced one winner and 99 capacity rejections.

I would next measure contention at the run lock and test a finer-grained alternative. The current service deliberately favours a straightforward queue and expiry policy over maximum parallelism on one service.

## Five-minute walkthrough

**0:00–1:00 · Define the inventory.** Open How it works and move the transfer stop. A seven-stop route has six scarce resources per seat. Draw [0,3), [3,6) and [1,4). Only the final request conflicts. Show the matrix, select one occupied seat and then choose a non-overlapping journey. Explain that the train number and physical seat alone are insufficient without a dated run.

**1:00–2:00 · Trace the transaction.** Use the booking screen to select a seat. A transaction claims a request key, locks the run, expires stale holds, reconstructs masks, chooses the entire group, inserts allocations in sorted order and stores the response. The trigger writes audit and outbox rows on each transition. Only then can the client see a hold. Explain how the same key behaves after a missing reply and what happens if another request changes the payload.

**2:00–3:00 · Race the deadline.** Simulate a delayed payment. The pending attempt stores a due time. No database transaction is sleeping. A worker locks the run and compares the deadline with the database clock. Equality expires the hold. Explain how a forced late callback is recorded and why it cannot displace another guest. Cancel a confirmed booking. The inventory is released and a simulated refund is recorded atomically. The queue scan keeps original arrival order while skipping incompatible requests.

**3:00–4:00 · Demonstrate contention.** Run The Last Seat and point out the difference between attempts and concurrent workers. A fresh synthetic service isolates the race. Select one completion on the timeline. Discuss the earlier deadlock, the revised insertion and the final active allocation count. Show the lock comparison and distinguish rejected demand, exhausted retries and actual errors. The full-route capacity bound is different from a mixed-journey workload.

**4:00–5:00 · Explain the evidence.** Show the failure lab and the before, during and after values. Walk through the transactional feed and WebSocket invalidation. Explain why losing a notification is recoverable. Mention the restart and database-outage process tests, the actual cache-hit measurements and the limits of a single-machine experiment. Finish with one concrete next experiment, such as testing per-seat locks at the same arrival rate and seed while measuring queue fairness and p99.

## Forty technical questions

### Inventory and allocation

**1. What exactly must never happen?** Two active allocations on the same run and seat must never share a travel leg. The same physical seat can legitimately appear in several active rows on adjacent or disjoint spans. The exclusion constraint encodes precisely that rule.

**2. Why half-open intervals?** The arrival stop consumes no outbound leg. The interval [0,3) occupies legs 0, 1 and 2, leaving leg 3 available. The overlap predicate for [a,b) and [c,d) is a < d and c < b. The API rejects a ≥ b.

**3. Why use masks if PostgreSQL already has ranges?** Masks let C++ rapidly compare many candidate seats and score remaining gaps. The database has the shared state and sees concurrent writes. Both representations are derived from the same station indices, and only range rows persist.

**4. What happens after 64 stops?** The Mask class owns a vector of 64-bit words. Each touched word receives a local mask. Right shift by zero handles an endpoint of 64. The property tests include 63, 64, 65 and 1,100 legs. The demo API and matrix still use the seeded six legs.

**5. What is the cost of searching?** With S seats and M legs, checking each mask takes O(S ceil(M/64)) in the worst case. Scoring gaps can require O(SM). These bounds exclude the SQL read, its ordering and rebuilding the masks, which can dominate a small route.

**6. How does best fit differ from first fit?** First fit keeps the earliest eligible seat in ID order. Best fit finds the smallest amount of unused space within a free interval containing the request. Both have stable tie-breaking, so a serial seeded workload is repeatable.

**7. Explain your fragmentation score.** Free intervals of lengths L and R remain after consuming part of a gap G. Minimising G² − L² − R² preserves the squared lengths of remaining contiguous gaps. For equal leftover length, cutting a gap into two equal pieces costs more than leaving it together.

**8. Did fragmentation awareness help?** In the isolated 180-request allocator benchmark with seed 27, all policies accepted 100 requests and used 201 of 240 seat-legs. First fit left two extra free gaps, while both scored policies left zero. The scored policies also took longer at p95. No admission advantage was observed on that example.

**9. How do you measure utilisation?** Sum the lengths of active allocations and divide by seats times legs. The exclusion rule prevents double-counting on a seat. Counting booking records alone is misleading because one full-route journey and two adjacent half journeys consume equal capacity.

**10. How do groups work?** An explicit seat pins an anchor. Otherwise the engine tries eligible anchors and ranks companions by preference, same coach, seat-number distance and gap cost. It inserts the plan in one transaction. The search is a heuristic with approximate geometry, and a group either fits fully or joins the queue or is rejected.

### Transactions and correctness

**11. Why PostgreSQL?** It combines durable transactions, foreign keys, half-open ranges, GiST and conditional uniqueness. This lets the final consistency rule live beside the data. A second API process cannot bypass the rule by using a different in-memory lock.

**12. Why install btree_gist?** A single GiST exclusion constraint has to compare the scalar run and seat IDs for equality and the range for overlap. The extension supplies the scalar operator classes. The constraint is restricted to rows marked active.

**13. Why is the deadline absent from the index predicate?** Time passing alone does not rewrite an index entry. The worker or lazy expiry path must explicitly change active to false in the same transaction that closes the hold. Until then the allocation remains protected.

**14. Why READ COMMITTED?** A normal reservation obtains the run lock and then reads current allocations in another statement. At this level that statement sees transactions committed while the lock was being acquired. The exclusion constraint remains the safety net for paths without that lock.

**15. What does the pessimistic mode sacrifice?** Two unrelated seats on the same service contend for one row. That can raise wait time and tail latency, but simplifies group planning, worker coordination and FIFO promotion. Locking per seat could improve throughput at the cost of harder multi-seat ordering.

**16. How does optimistic mode detect a stale decision?** It reads a run revision, makes a plan and increments the revision only if it still matches. A zero-row update aborts the decision and triggers replanning. This experimental mode is isolated from ordinary bookings. The database still checks the actual ranges.

**17. How can an exclusion constraint cause a deadlock?** Concurrent inserts can each observe uncommitted conflicting tuples and wait for each other to finish. PostgreSQL breaks a cycle, or a timeout aborts a statement. The earlier interrupted report demonstrates why safety alone says little about service quality.

**18. How did you address that?** The allocator uses INSERT with ON CONFLICT DO NOTHING RETURNING seat. If the returned set is empty the entire transaction unwinds. A bounded retry reads the committed inventory again. Speculative insertion reduces cyclic waits while retaining the exclusion rule.

**19. Which errors do you retry?** Explicit optimistic or insertion conflicts and SQL states for exclusion violations, deadlocks, serialization failures and lock timeouts. The maximum is six attempts including the first. Jitter spreads retries. Ambiguous commit outcomes require an idempotent client lookup or replay.

**20. Can the connection pool run out?** Yes. Each process limits leases to 16 and gives up after a three-second wait. Each transaction exclusively owns one connection through RAII. The API can return 503. Pool sizing must account for the number of replicas and background jobs.

### Lifecycle, fairness and recovery

**21. When does a hold begin?** The database calculates its expiry when inserting the hold. The ordinary TTL is 120 seconds. The browser displays a countdown from the server response and refreshes it. The visual clock cannot authorise a payment.

**22. What if payment and expiry meet exactly?** The run lock serialises the competing actions. A strictly future deadline is required at the database check. Equality loses. An already confirmed booking has a closed hold and is ignored by expiry.

**23. Why both lazy and active expiry?** Active expiry reclaims inventory when no customers are searching. Lazy expiry prevents a normal reservation from waiting for the next sweep. Both paths use the same lifecycle operations under a run lock.

**24. Why SKIP LOCKED?** Multiple workers can move past a service already being maintained. The next sweep can revisit skipped work. It does not guarantee fairness on its own. Normal reservations still run lazy maintenance on their service.

**25. What makes a retry idempotent?** A primary key combines the guest and idempotency key. The original path, JSON body and response commit with the mutation. A duplicate gets the original result. Changed inputs return 409. A new key means a new intent.

**26. What happens if the response disappears after commit?** The client can reuse the same key and body or fetch the booking. The lost-response exercise returns an explicit uncertain acknowledgment after settling. It models the client’s uncertainty without physically dropping a socket.

**27. Can a duplicate callback charge twice?** All payments are synthetic. The state machine short-circuits already settled bookings and a partial unique index permits one SUCCESS per booking. The duplicate fault invokes settlement twice and checks the recorded count.

**28. What if an approved payment arrives after release?** The server records a late attempt without recreating ownership. A real gateway would require an independent ledger, reconciliation against a provider transaction ID and potentially a compensating refund. This local simulation has no bank settlement.

**29. How is waitlist fairness defined?** Each release scans the run in original entry order. A group can be skipped only when its complete request cannot fit. The position survives the skip. There is no strict guarantee against starvation while large groups continually fail to fit.

**30. Can a cancellation promote the same guest twice?** The run lock serialises ordinary releases. The queue scan claims eligible booking rows, updates the state to HELD, records the promotion and creates one hold. A subsequent worker no longer finds a waiting row with that status.

### Operations and evidence

**31. Why an outbox?** Publishing after commit can lose an event if the process crashes in between. Publishing before commit can report a change that rolls back. Here an audit trigger adds the outbox row within the booking transaction. A worker publishes committed rows later.

**32. What does at-least-once mean here?** An interrupted relay can retry an event. The feed is keyed by event ID so a second insert has no extra effect. WebSocket messages merely invalidate views and may be missed. Polling and durable reads recover the visible state.

**33. How do you know two instances work?** The integration script alternates 32 first-seat requests between two independently listening API processes. It checks that only one obtains the hold, then exercises ownership, replayed cancellation and promotion against the same PostgreSQL cluster.

**34. What did the outage test actually do?** It started a separate temporary cluster and API, killed that API with a pending settlement and restarted it after the deadline for reconciliation. It then stopped PostgreSQL, checked readiness and liveness separately, restarted it and verified the confirmed record and invariants.

**35. Why use MyRedis only for metadata?** Station names can tolerate a short period of staleness. Seat claims cannot. The adapter uses the shared server's RESP2 support, GET and SET with a 60-second expiry. A cache outage falls back to PostgreSQL without changing any booking rule.

**36. What does the cache benchmark prove?** It measures end-to-end local HTTP reads of one repeated key. Each cache served 149 of 150 requests from cache. The intentionally unreachable cache fell back 150 times. A single hot key cannot establish a real-world hit distribution.

**37. Were there 10,000 simultaneous connections?** No. The experiment scheduled 10,000 operations through ten concurrent workers. Each worker called the same C++ reservation logic and committed a PostgreSQL transaction. A separate k6 workload exercised the HTTP layer. These experiments answer different questions.

**38. How do you calculate p95?** Sort attempt durations and take the nearest-rank value at ceil(0.95N). Attempt duration includes acquisition, SQL, retries and backoff. It excludes time waiting for the configured start schedule. Different workloads have different outcome mixes, so compare the distributions with context.

**39. What does zero violations guarantee?** It means the implemented predicates found none in the sampled database state. They cover active overlaps, invalid spans and counts, hold flags, transitions, payment counts, promotions and selected orphan checks. They cannot prove every possible interleaving safe. Database constraints and adversarial tests provide additional evidence.

**40. What would you improve first?** I would instrument database wait events separately from network round trips and compare a per-seat locking design under the same arrivals and demand. I would track tail latency, exhausted retries, fairness and correctness together. Before exposing the app publicly I would also isolate blocking work and add identity, retention, least privilege and admission control.

## Three evidence-backed résumé bullets

- Built a C++20 and PostgreSQL reservation engine with half-open journey ranges and GiST exclusion constraints. A local 10-worker run confirmed 100 reservations and rejected 9,900 capacity conflicts across 10,000 full-route attempts, with zero detected invariant violations.
- Implemented transactional holds, idempotent payments, cancellation and waitlist promotion. Verified exclusive allocation with 32 competing HTTP requests across two API processes sharing PostgreSQL.
- Integrated Redis and MyRedis for station metadata. Measured 149 cache hits in 150 repeated local reads for each and verified database fallback for all 150 requests with the cache unavailable.
