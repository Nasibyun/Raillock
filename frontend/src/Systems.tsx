import { useState } from 'react'
import {
  ArrowRight,
  Database,
  LayoutDashboard,
  Layers3,
  Radio,
  Server,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react'
import { api, useHealth, sum, type Ticket } from './data'
import { Head, ErrorBox, Field, Link } from './ui'
const tests = {
  rollback: ['Transaction rollback', 'Roll back the hold to a savepoint and reserve the same seat again.'],
  duplicate: ['Duplicate callback', 'Apply a synthetic approval twice and count the recorded successes.'],
  timeout: ['Payment timeout', 'Move a pending attempt to its due time, then invoke reconciliation.'],
  delayed: [
    'Delayed expiry worker',
    'Advance the hold to its deadline, then invoke the expiry worker logic.',
  ],
  outbox: [
    'Outbox interruption',
    'Roll back delivery before acknowledgment. Replay the batch twice into the deduplicating feed.',
  ],
}
type Snapshot = { checks: Record<string, number>; payments: number; active: number; pendingEvents: number }
type Recovery = { before: Snapshot; during: Snapshot; after: Snapshot; booking: Ticket; first: string }
export function Failure() {
  const [k, set] = useState<keyof typeof tests>('rollback'),
    [r, result] = useState<Recovery>(),
    [pending, load] = useState(false),
    [err, fail] = useState('')
  const health = useHealth()
  async function run() {
    load(true)
    fail('')
    result(undefined)
    try {
      result(await api<Recovery>('failures', { mode: k }))
    } catch (e) {
      fail((e as Error).message)
    } finally {
      load(false)
    }
  }
  return (
    <div className="wrap">
      <Head label="Recovery testing" title="Failure lab">
        Run a controlled fault on an isolated service. The lab samples three points inside a single database
        transaction.
      </Head>
      <div className="cols">
        <div className="panel">
          <TriangleAlert className="accent" />
          <Field name="Fault">
            <select
              value={k}
              disabled={pending}
              onChange={(e) => {
                set(e.target.value as keyof typeof tests)
                result(undefined)
              }}
            >
              {Object.entries(tests).map(([v, [l]]) => (
                <option value={v} key={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <p>{tests[k][1]}</p>
          <button className="primary wide" disabled={pending || !health.data?.local} onClick={run}>
            {pending ? 'Testing…' : 'Run recovery test'}
            <ArrowRight />
          </button>
          {!health.data?.local && <p>Available only on the local server.</p>}
          {err && <ErrorBox e={err} />}
        </div>
        <div className="panel">
          <h2>Recovery report</h2>
          {!r ? (
            <p>Choose a fault to inspect real changes in inventory, payments and event delivery.</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Sample</th>
                      <th>Active</th>
                      <th>Successes</th>
                      <th>Unsent</th>
                      <th>Violations</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(['before', 'during', 'after'] as const).map((x) => (
                      <tr key={x}>
                        <td>{x}</td>
                        <td>{r[x].active}</td>
                        <td>{r[x].payments}</td>
                        <td>{r[x].pendingEvents}</td>
                        <td>{sum(r[x].checks)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                At injection · {r.first} &nbsp; → &nbsp; Final state · {r.booking.status}
              </p>
              <h3>Persisted transitions</h3>
              {r.booking.history.map((e) => (
                <div className="entry" key={e.state}>
                  <time>{new Date(e.at).toLocaleTimeString()}</time>
                  <em className={e.state}>{e.state}</em>
                </div>
              ))}
              <details>
                <summary>Invariant details</summary>
                <pre>{JSON.stringify(r.after.checks, null, 2)}</pre>
              </details>
            </>
          )}
        </div>
      </div>
      <div className="panel">
        <h3>Process-level failures</h3>
        <p>
          Restart and database outage tests run outside the browser against disposable local processes. This
          page cannot stop a live service or change network settings.
        </p>
        <Link to="architecture">Explore failure boundaries</Link>
      </div>
    </div>
  )
}
const nodes = [
  [
    LayoutDashboard,
    'React console',
    'A guest session owns its bookings. TanStack Query refetches snapshots on WebSocket invalidation and periodically checks for missed updates.',
  ],
  [
    Server,
    'Drogon API',
    'Each mutation uses a session-scoped idempotency key. Matching payloads replay the stored result. Different inputs with the same key fail with HTTP 409.',
  ],
  [
    Layers3,
    'Booking engine',
    'The engine locks the service row, expires stale holds, tests bitmasks and assigns the entire group inside one transaction. Ordinary bookings use pessimistic locking.',
  ],
  [
    Database,
    'PostgreSQL',
    'A partial GiST exclusion constraint prevents overlapping active int4range allocations on the same seat and dated run. Adjacent ranges can share an endpoint.',
  ],
  [
    Radio,
    'Outbox relay',
    'An audit trigger appends events. Workers claim batches using SKIP LOCKED and insert into a feed keyed by event ID. The interface can reread the feed after a disconnect.',
  ],
] as const
export function Architecture() {
  const [idx, set] = useState(2),
    [Icon, title, desc] = nodes[idx]
  return (
    <div className="wrap">
      <Head label="Engineering notes" title="System architecture">
        Follow a booking through the modular C++20 service. Select a component to inspect its
        responsibilities.
      </Head>
      <div className="panel">
        <div className="diagram">
          {nodes.map(([I, l], i) => (
            <button key={l} aria-pressed={idx === i} onClick={() => set(i)}>
              <I />
              {l}
            </button>
          ))}
        </div>
        <div className="detail">
          <Icon />
          <div>
            <h2>{title}</h2>
            <p>{desc}</p>
          </div>
        </div>
      </div>
      <div className="cols equal">
        {[
          [
            'Data model',
            'Train → dated run → run seats. The booking connects a guest and passengers to one or more seat allocations. The run ID separates dates and experiments.',
          ],
          [
            'Transaction boundary',
            'A hold commits before the payment request. A database timestamp decides if settlement is still valid after the run lock is acquired. Equality means expiry.',
          ],
          [
            'Booking lifecycle',
            'Created → held → payment pending → confirmed. Declines release seats. Cancellations after confirmation record a simulated refund. A promoted queue entry always becomes a hold first.',
          ],
          [
            'Allocation cost',
            'First fit chooses the first free seat. Best fit minimises leftover space. Fragmentation-aware allocation minimises G² − L² − R², where a free gap G becomes two free tails L and R.',
          ],
          [
            'Fairness',
            'A release triggers an oldest-first scan. Earlier incompatible groups retain their timestamp and can be skipped. A large group may still starve on a busy service.',
          ],
          [
            'Cache and recovery',
            'Only station metadata is cacheable. PostgreSQL owns every reservation. Delayed settlement and event delivery are persisted so another worker can resume them.',
          ],
          [
            'Lock trade-offs',
            'Locking one run simplifies fairness and expiry, but serialises independent seats. Revision checks and exclusion-only writes are available in the simulation lab. Both may exhaust their retry budgets.',
          ],
          [
            'Consistency',
            'The checker compares active rows, spans, booking states, successful payments, hold flags and promotions. Database constraints enforce ownership of inventory and audit transitions.',
          ],
        ].map(([title, copy]) => (
          <section key={title} className="panel">
            <h3>{title}</h3>
            <p>{copy}</p>
          </section>
        ))}
      </div>
      <Link to="failure">Test recovery</Link>
    </div>
  )
}
