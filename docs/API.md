# RailLock API guide

The base path is `/api/v1`. Use the [OpenAPI 3.1 file](openapi.yaml) for schemas. The following PowerShell example creates a guest, finds a service, asks for any free seat and confirms it. Run it on a local disposable instance.

```powershell
$base = 'http://localhost:8080/api/v1'
$guest = Invoke-RestMethod -Method Post -Uri "$base/sessions" -ContentType 'application/json' -Body '{}'
$headers = @{ Authorization = "Bearer $($guest.token)" }
$train = (Invoke-RestMethod "$base/trains")[0]
$headers['Idempotency-Key'] = [guid]::NewGuid().ToString()
$body = @{ run=$train.id; a=0; b=3; qty=1; alias='Guest A'; wait=$false } | ConvertTo-Json
$ticket = Invoke-RestMethod -Method Post -Uri "$base/holds" -Headers $headers -ContentType 'application/json' -Body $body
$ticket
if ($ticket.status -eq 'HELD') {
  $headers['Idempotency-Key'] = [guid]::NewGuid().ToString()
  $payment = @{ booking=$ticket.id; mode='success' } | ConvertTo-Json
  Invoke-RestMethod -Method Post -Uri "$base/payments/simulate" -ContentType 'application/json' -Headers $headers -Body $payment
}
```

## Access and replay

A guest receives a random bearer token once. PostgreSQL stores its digest. The browser remembers the token in local storage. A fresh browser profile creates a separate guest. Losing the token loses access to personal tickets. Do not share it.

POST operations other than guest issuance need an **Idempotency-Key** between 8 and 100 characters. Use a new UUID for each new intent. Repeating the same key and body replays the initial response even if the booking has since changed. The path is part of the identity. For an uncertain settlement, use GET to read the current state.

| Method | Path after the base | Behaviour |
| --- | --- | --- |
| GET | /health, /readiness | Process liveness and independent database readiness |
| GET | /stations, /trains | Station directory and today’s departures by origin date in IST. A train entry's id is its run ID |
| GET | /calendar | First date in the rolling 14-day service calendar |
| GET | /trains/{offset} | Use offset 0 through 13. The publicNumber field preserves letters and leading zeroes. Internal numbers 101–103 are lab fixtures. |
| GET | /runs/{id}/stops | Train-specific ordered stations. A repeated station retains distinct indices. |
| GET | /runs/{id}/inventory | Seats, active and recent allocations, waiting demand, checks, feed and HTTP summary |
| GET | /runs/{id}/coaches, /runs/{id}/availability | Same complete snapshot. Filter locally for the desired interval |
| POST | /holds, /bookings | Create one atomic hold or a queue entry |
| GET | /bookings | Latest 24 user bookings across normal services |
| GET | /bookings/{id}, /holds/{id}, /waitlist/{id} | Read the same owner's record by booking ID |
| POST | /bookings/{id}/cancel | Empty JSON object. Release or record a simulated refund |
| POST | /payments/simulate | Numeric booking ID and mode |
| POST | /simulations | Create an isolated operator experiment |
| GET | /simulations | Latest 30 summaries in this session |
| GET | /simulations/{id}, /simulations/{id}/report | Configuration, status, measured report, samples and timeline |
| POST | /simulations/{id}/stop | Empty object. Stops scheduling more work. In-flight transactions may finish |
| POST | /failures | Local mode only. Takes mode rollback, duplicate, timeout, delayed or outbox |
| GET | /metrics/summary | Process-local HTTP and metadata-cache measurements |
| WebSocket | /updates | Non-sensitive inventory invalidation notifications. Refresh the service snapshot |

Prometheus text is at the unversioned `/metrics` endpoint. Inventory responses omit guest aliases. Booking and simulation ownership checks use the bearer token. The deployment guide explains local and restricted operator access.

## Hold fields

`run` is required. `a` and `b` are zero-based stop positions with 0 ≤ a < b < stop count. `seat` is the numeric seat ID in the run inventory. Omit it or send zero for automatic assignment. A selected seat is mandatory. `qty` ranges from one to six and `pref` is Any, Window, Aisle, Upper or Lower. The lead `alias` must be fictional and at most 40 bytes. Additional passengers receive numbered aliases. Set `wait` to true to enter the queue when no compatible plan exists. The allocator accepts first, best or fragment in `algo`.

Payment modes are success, fail, delayed, timeout, duplicate, lost and late. Delayed confirmation takes about five seconds. Timeout creates a pending attempt due in three seconds. Lost commits and returns an uncertain acknowledgment. Late sets settlement due after 125 seconds, beyond the standard hold deadline. None contacts a payment provider.

## Workload example

```json
{
  "scenario": "rush", "attempts": 10000, "workers": 10,
  "trains": 1, "coaches": 4, "seats": 100, "rate": 0,
  "ttl": 120, "success": 100, "cancel": 0,
  "distribution": "full", "algo": "first",
  "lock": "pessimistic", "seed": 2027
}
```

Presets populate fields in the browser. Send the full settings when calling the API directly. The delay scenario forces one-second holds. Duplicate mode reuses the preceding attempt for every second request. Waitlist mode requires pessimistic locking and caps the workload at 500. One experiment may be queued or running across all instances. Use rate zero for no pacing, or choose a start rate that completes the planned schedule within 120 seconds. A separate 150-second worker limit stops further scheduling. Reported transaction time includes retries and excludes the scheduled delay. Export buttons serialise the current API report locally. No external target URL is accepted.

## Error handling

Each response includes an X-Request-ID. Error JSON includes error and requestId. A 200 with REJECTED is an expected capacity result. A 202 indicates uncertain payment acknowledgment. Input errors use 400, invalid sessions 401, restricted operations 403, missing or foreign records 404, duplicate-key conflicts or exhausted retries 409, rate limits 429 and service failures 5xx. A database failure can leave a client unsure whether commit occurred. Reuse the original key before creating another intent.
