import { useState } from 'react'
import { ArrowRight, TriangleAlert } from 'lucide-react'
import { api, useHealth, sum, type Ticket } from './data'
import { Head, ErrorBox, Field } from './ui'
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
      </div>
    </div>
  )
}
