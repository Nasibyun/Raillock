import { Check, ShieldCheck } from 'lucide-react'
import { useRun, fmt, sum } from './data'
import { Service, Head, ErrorBox, Feed, Link, Metrics } from './ui'
export function Control() {
  const m = useRun(),
    i = m.inv.data
  const a = i?.allocations.filter((x) => x.active) ?? []
  return (
    <div className="wrap">
      <Head label="Live operations" title="Control room">
        Inventory follows the selected service. HTTP measurements cover the last ten seconds on this API
        instance.
      </Head>
      {m.error ? (
        <ErrorBox e={m.error} />
      ) : !i ? (
        <p>Connecting…</p>
      ) : (
        <>
          <section className="panel">
            <Service {...m} />
            <Metrics
              items={[
                ['Confirmed seats', a.filter((x) => x.state === 'CONFIRMED').length],
                ['Active holds', a.filter((x) => x.state !== 'CONFIRMED').length],
                ['Waitlisted', i.queue.length],
                ['Active DB sessions', i.connections],
                ['HTTP req/s', fmt(i.http.rps, 1)],
                ...([50, 95, 99].map((p) => ['P' + p + ' · ms', fmt(i.http['p' + p], 2)]) as [
                  string,
                  string,
                ][]),
              ]}
            />
          </section>
          <div className="cols">
            <div>
              <div className="panel">
                <h2>Coach utilisation</h2>
                {[1, 2, 3].map((c) => {
                  const seats = i.seats.filter((s) => s.coach === c),
                    v =
                      (100 *
                        a
                          .filter((x) => seats.some((s) => s.id === x.seat))
                          .reduce((v, x) => v + x.b - x.a, 0)) /
                      ((m.info.codes.length - 1) * seats.length)
                  return (
                    <div className="util" key={c}>
                      <div className="row">
                        <b>Coach C{c}</b>
                        <small>{fmt(v, 1)}%</small>
                      </div>
                      <progress value={v} max="100" />
                    </div>
                  )
                })}
                <Link to="inventory">Inspect seat segments</Link>
              </div>
              <div className="panel">
                <div className="row">
                  <h2>Consistency checks</h2>
                  <ShieldCheck />
                </div>
                <p>{sum(i.checks)} violations · PostgreSQL connected</p>
                {Object.entries(i.checks).map(([k, v]) => (
                  <div key={k} className="entry">
                    {k}
                    <span>{v || <Check size={16} />}</span>
                  </div>
                ))}
                <p>Metadata cache · {i.http.cache ?? 'disabled'}</p>
                <button className="secondary" onClick={() => m.inv.refetch()} disabled={m.inv.isFetching}>
                  {m.inv.isFetching ? 'Checking…' : 'Check again'}
                </button>
              </div>
            </div>
            <div className="panel">
              <h2>Transaction feed</h2>
              <p>Last 40 published transitions · service {m.info.no}</p>
              <Feed codes={m.info.codes} events={i.events} />
            </div>
          </div>
        </>
      )}
    </div>
  )
}
