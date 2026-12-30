import { useEffect, useState, useRef, lazy, Suspense } from 'react'
import { Play, Square, Download, Armchair, ShieldCheck, ArrowRight, RotateCw } from 'lucide-react'
import { useData, api, type Config, type Result, busy, useHealth, algos, locks, fmt } from './data'
import { Head, Field, Metrics, ErrorBox } from './ui'
const Plot = lazy(() => import('./Plot'))
const base: Config = {
  scenario: 'normal',
  attempts: 100,
  seats: 24,
  trains: 1,
  coaches: 1,
  workers: 4,
  rate: 25,
  ttl: 120,
  success: 98,
  cancel: 3,
  algo: 'first',
  lock: 'pessimistic',
  distribution: 'mixed',
  seed: 2027,
}
const presets: Record<string, [string, Partial<Config>]> = {
  normal: ['Normal traffic', {}],
  morning: ['Morning rush', { attempts: 500, coaches: 3, seats: 80, rate: 100, workers: 8 }],
  rush: [
    'Tatkal-like demand',
    {
      attempts: 10000,
      workers: 10,
      coaches: 4,
      seats: 100,
      rate: 0,
      success: 100,
      cancel: 0,
      distribution: 'full',
    },
  ],
  last: [
    'Single seat',
    {
      attempts: 100,
      seats: 1,
      distribution: 'full',
      success: 100,
      cancel: 0,
      rate: 0,
      lock: 'exclusion',
      workers: 10,
    },
  ],
  cancel: ['Mass cancellations', { cancel: 80, rate: 0 }],
  delay: ['Payment delays', { ttl: 1, rate: 0 }],
  duplicate: ['Duplicate storm', { rate: 0, lock: 'exclusion' }],
  wait: ['Waitlist promotion', { seats: 4, cancel: 35, rate: 0, distribution: 'full' }],
  fragment: ['Fragmented inventory', { distribution: 'short', algo: 'fragment', rate: 0, seats: 14 }],
}
function useSim(key: string) {
  const [id, select] = useState(Number(sessionStorage[key])),
    [error, fail] = useState(''),
    [starting, set] = useState(false)
  const health = useHealth()
  const q = useData<Result>(id ? 'simulations/' + id : '', false)
  const r = q.data
  const running = starting || busy(r)
  useEffect(() => {
    if (!busy(r)) return
    let timer = setInterval(() => q.refetch({ cancelRefetch: false }), 300)
    return () => clearInterval(timer)
  }, [r?.status, id])
  async function start(c: Config) {
    fail('')
    set(true)
    try {
      const answer = await api<{ id: number }>('simulations', c)
      sessionStorage[key] = answer.id
      select(answer.id)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      set(false)
    }
  }
  async function stop() {
    try {
      await api('simulations/' + id + '/stop', {})
      q.refetch()
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return {
    r,
    running,
    start,
    stop,
    error: error || q.error?.message,
    local: health.data?.local,
    admin: health.data?.admin,
  }
}
function Export({ r }: { r: Result }) {
  function download(csv: boolean) {
    const rows = Object.entries({ ...r.config, ...r.report, run: r.id, created: r.created, status: r.status })
    const content = csv
      ? 'field,value\n' +
        rows
          .map(
            ([k, v]) =>
              k + ',"' + String(typeof v === 'object' ? JSON.stringify(v) : v).replaceAll('"', '""') + '"',
          )
          .join('\n')
      : JSON.stringify(r, null, 2)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([content], { type: csv ? 'text/csv' : 'application/json' }))
    a.download = 'RailLock-' + r.id + (csv ? '.csv' : '.json')
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <div className="actions">
      {['JSON', 'CSV'].map((k) => (
        <button className="secondary compact" key={k} onClick={() => download(k === 'CSV')}>
          <Download size={14} />
          {k}
        </button>
      ))}
    </div>
  )
}
function Timeline({ r }: { r: Result }) {
  const [pos, set] = useState(-1)
  const events = r.report.timeline ?? [],
    event = events[pos] ?? events.at(-1)
  if (!event) return <p>Waiting for committed outcomes…</p>
  return (
    <div className="timeline">
      <div className="row">
        <h3>Request timeline</h3>
        <small>Last {events.length} completions</small>
      </div>
      <input
        aria-label="Inspect completion"
        type="range"
        min={0}
        max={events.length - 1}
        value={pos === -1 ? events.length - 1 : pos}
        onChange={(e) => set(+e.target.value)}
      />
      <div className="row mono">
        <span>
          #{event.request} · +{fmt(event.at, 1)} ms
        </span>
        <em className={event.state}>{event.state}</em>
        <span>{fmt(event.ms, 2)} ms</span>
      </div>
    </div>
  )
}
export function Race() {
  const [n, set] = useState(100)
  const { start, stop, r, running, error, local, admin } = useSim('race')
  const a = r?.report
  return (
    <section className="race">
      <div>
        <div className="kicker">Concurrency experiment</div>
        <h2>The Last Seat</h2>
        <p>
          One seat left. Send competing requests through the same PostgreSQL exclusion constraint and see
          which transaction commits.
        </p>
        <div className="options">
          {[2, 10, 100, 1000].map((x) => (
            <button
              key={x}
              disabled={running || (!local && x > 100)}
              aria-pressed={x === n}
              onClick={() => set(x)}
            >
              {fmt(x)}
            </button>
          ))}
        </div>
        <button
          className="primary"
          disabled={!admin}
          onClick={() =>
            running
              ? stop()
              : start({
                  ...base,
                  ...presets.last[1],
                  scenario: 'last',
                  workers: Math.min(n, local ? 10 : 4),
                  attempts: n,
                })
          }
        >
          {running ? <Square /> : r ? <RotateCw /> : <Play />}
          {running ? 'Stop race' : r ? 'Run again' : 'Run experiment'}
        </button>
        {!admin && <p>Requires a connected operator session.</p>}
        {error && <ErrorBox e={error} />}
      </div>
      <div className="raceDisplay">
        <div className="raceDiagram">
          <div
            className="dots"
            title="First 100 request IDs at most. Orange marks returned rejections, green marks the winner."
          >
            {Array.from({ length: Math.min(100, r?.config.attempts ?? n) }, (_, i) => (
              <i
                key={i}
                className={
                  a?.winner?.request === i + 1
                    ? 'won'
                    : a?.timeline?.some((e) => e.request === i + 1) ||
                        (r?.status === 'complete' &&
                          a?.successful === 1 &&
                          a?.rejected === r.config.attempts - 1)
                      ? 'lost'
                      : ''
                }
              />
            ))}
          </div>
          <ArrowRight />
          <div>
            <ShieldCheck size={32} />
            <small>GiST</small>
          </div>
          <ArrowRight />
          <div>
            <Armchair size={31} />
            <small>{a?.active === 1 ? 'Taken' : 'Seat 01'}</small>
          </div>
        </div>
        <div className="row">
          <small>{r ? 'Run ' + r.id + ' · ' + r.status : 'Ready · up to 10 workers'}</small>
          <small>{a?.winner ? 'Winner #' + a.winner.request : 'Full route'}</small>
        </div>
        <Metrics
          items={[
            ['Completed', fmt(a?.completed)],
            ['Confirmed', fmt(a?.successful)],
            ['Rejected', fmt(a?.rejected)],
            ['Violations', fmt(a?.violations)],
          ]}
        />
        {r && (
          <>
            <Timeline r={r} />
            <p>
              {fmt(a?.conflicts)} transaction conflicts · {fmt(a?.retries)} retries · {fmt(a?.errors)} errors
              · {fmt(a?.active)} active
            </p>
          </>
        )}
      </div>
    </section>
  )
}
function Report({ r }: { r: Result }) {
  const a = r.report
  return (
    <div className="panel">
      <div className="row">
        <h2>
          Run {r.id} · {r.status}
        </h2>
        {!busy(r) && <Export r={r} />}
      </div>
      <progress value={a.completed || 0} max={r.config.attempts} />
      <div className="row">
        <small>
          {fmt(a.completed)} of {fmt(r.config.attempts)} attempts
        </small>
        <small>{fmt(a.seconds, 2)} s</small>
      </div>
      <Metrics
        items={[
          ['Confirmed', fmt(a.successful)],
          ['Rejected', fmt(a.rejected)],
          ['Requests / s', fmt(a.rps, 1)],
          ['Violations', fmt(a.violations)],
        ]}
      />
      <Suspense fallback={<p>Drawing measured series…</p>}>
        <Plot data={a.series ?? []} />
      </Suspense>
      <Timeline r={r} />
      <Metrics
        items={Object.entries({
          submitted: 'Submitted',
          p50: 'P50 · ms',
          p95: 'P95 · ms',
          p99: 'P99 · ms',
          bookingsPerSec: 'Confirmed / s',
          conflicts: 'Conflicts',
          retries: 'Retries',
          exhausted: 'Retry limit',
          waitlisted: 'Waitlisted',
          promoted: 'Promoted',
          expired: 'Expired',
          duplicates: 'Duplicates',
          failed: 'Failed payments',
          refunded: 'Refunds',
          errors: 'Server errors',
          connections: 'Active DB sessions',
          utilisation: 'Utilisation %',
          fragmentation: 'Extra gaps',
          active: 'Active allocations¹',
          lockQueryMs: 'Lock SQL · ms',
        }).map(([k, l]) => [l, fmt(a[k], 2)])}
      />
      <p className="hint">
        ¹ Active allocations can reuse one physical seat. Lock SQL includes round trips. Outcomes reflect
        initial responses. Expiry and promotion are sampled at report time.
      </p>
      {a.environment && (
        <details>
          <summary>Environment and checks</summary>
          <pre>
            {JSON.stringify({ config: r.config, environment: a.environment, checks: a.checks }, null, 2)}
          </pre>
        </details>
      )}
    </div>
  )
}
export function Lab() {
  const [c, set] = useState<Config>(base)
  const { start, stop, r, running, error, local, admin } = useSim('lab')
  function preset(k: string) {
    const config = { ...base, ...presets[k][1], scenario: k }
    if (!local) {
      config.attempts = Math.min(100, config.attempts)
      config.workers = Math.min(4, config.workers)
    }
    set(config)
  }
  const inputs: [keyof Config, string, number, number][] = [
    ['attempts', 'Total attempts', 1, local ? 10000 : 100],
    ['workers', 'Concurrent workers', 1, local ? 12 : 4],
    ['trains', 'Trains', 1, local ? 48 : 4],
    ['coaches', 'Coaches per train', 1, 5],
    ['seats', 'Seats per train', c.coaches, c.coaches * 40],
    ['rate', 'Arrivals / s · 0 uncapped', 0, local ? 10000 : 100],
    ['ttl', 'Hold duration · s', 1, 120],
    ['seed', 'Random seed', 0, 1e9],
    ['success', 'Payment success %', 0, 100],
    ['cancel', 'Cancellation %', 0, 100],
  ]
  return (
    <div className="wrap">
      <Head label="Workload generator" title="Simulation lab">
        Run scheduled attempts against isolated inventory. Workers cap simultaneous transactions. Arrival rate
        caps starts per second.
      </Head>
      <div className="cols">
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault()
            start(c)
          }}
        >
          <Field name="Scenario">
            <select value={c.scenario} onChange={(e) => preset(e.target.value)}>
              {Object.entries(presets).map(([k, [label]]) => (
                <option value={k} key={k}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <div className="fields">
            {inputs.map(([k, l, min, max]) => (
              <Field key={k} name={l}>
                <input
                  required
                  type="number"
                  min={min}
                  max={max}
                  value={c[k]}
                  disabled={c.scenario === 'delay' && ['ttl', 'success', 'cancel'].includes(k)}
                  onChange={(e) => set({ ...c, [k]: +e.target.value })}
                />
              </Field>
            ))}
          </div>
          {(
            [
              [
                'distribution',
                'Journey distribution',
                { full: 'Full route', mixed: 'Mixed journeys', short: 'One segment' },
              ],
              ['algo', 'Allocation', algos],
              ['lock', 'Concurrency', locks],
            ] as const
          ).map(([k, label, options]) => (
            <Field name={label} key={k}>
              <select
                value={c[k]}
                disabled={c.scenario === 'wait' && k === 'lock'}
                onChange={(e) => set({ ...c, [k]: e.target.value })}
              >
                {Object.entries(options).map(([name, v]) => (
                  <option value={name} key={name}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
          ))}
          {c.scenario === 'delay' && (
            <p>
              All payments are delayed five seconds against a one-second hold. Success and cancellation
              controls are ignored.
            </p>
          )}
          {running ? (
            <button className="secondary wide" type="button" onClick={stop}>
              <Square />
              Stop run
            </button>
          ) : (
            <button className="primary wide" disabled={!admin}>
              <Play />
              Start simulation
            </button>
          )}
          {!admin && <p>Operator access is required to start a run.</p>}
          {error && <ErrorBox e={error} />}
        </form>
        {r ? (
          <Report r={r} />
        ) : (
          <div className="panel empty">
            <ShieldCheck size={52} />
            <h2>Ready for a workload</h2>
            <p>
              Results appear here once a worker claims your run. Select Single seat to see contention or
              compare allocation strategies with one worker and the same seed.
            </p>
          </div>
        )}
      </div>
      <Race />
    </div>
  )
}
export function Benchmarks() {
  const q = useData<Result[]>('simulations', 5000)
  const [id, set] = useState(0)
  const r = useData<Result>(id ? 'simulations/' + id : '', 3000)
  return (
    <div className="wrap">
      <Head label="Measured performance" title="Benchmarks">
        Compare this session’s latest 30 runs. Match the seed, journey mix and number of workers before
        comparing strategies.
      </Head>
      {q.error && <ErrorBox e={q.error} />}
      <div className="panel overflow-x-auto">
        <table>
          <thead>
            <tr>
              {[
                'Run',
                'Scenario',
                'Strategy',
                'Workers',
                'Attempts',
                'Confirmed',
                'Rejects',
                'Req/s',
                'P95 ms',
                'Usage',
                'Violations',
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {q.data?.map((x) => (
              <tr key={x.id}>
                <td>
                  <button className="textLink" onClick={() => set(x.id)}>
                    #{x.id}
                  </button>
                </td>
                <td>{x.config.scenario}</td>
                <td>{x.config.algo}</td>
                <td>{x.config.workers}</td>
                <td>{x.config.attempts}</td>
                <td>{fmt(x.report.successful)}</td>
                <td>{fmt(x.report.rejected)}</td>
                <td>{fmt(x.report.rps, 1)}</td>
                <td>{fmt(x.report.p95, 2)}</td>
                <td>{fmt(x.report.utilisation, 1)}%</td>
                <td>{fmt(x.report.violations)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!q.data?.length && (
          <p>
            No runs yet.{' '}
            <a href="#/simulation" className="textLink">
              Start a simulation
            </a>
          </p>
        )}
      </div>
      {r.data && <Report r={r.data} />}
      <div className="panel">
        <h3>Reproduce the reference workloads</h3>
        <p>
          With the local API on port 8080, run <code>python benchmarks/run.py</code> from the source
          directory. The archive includes the original machine-readable reports.
        </p>
      </div>
    </div>
  )
}
