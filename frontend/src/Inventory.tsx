import { service, remember, remembered, nameOf, clock, plus, duration, dateOf } from './network'
import { useState, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Armchair, ArrowRight, Clock3 } from 'lucide-react'
import {
  api,
  algos,
  useRun,
  useData,
  overlaps,
  seatName,
  type Inventory,
  type Seat,
  type Ticket,
  type Span,
} from './data'
import { Journey, Service, Field, Head, ErrorBox, Link, Metrics } from './ui'
function Segments({ items, codes }: { codes: string[]; items: Inventory['allocations'] }) {
  return (
    <div className="segments">
      {codes.slice(0, -1).map((x, i) => {
        const item = items.find((s) => s.active && overlaps(s, i, i + 1))
        return (
          <span
            key={i}
            title={nameOf(codes[i]) + ' → ' + nameOf(codes[i + 1]) + ' · ' + (item?.state ?? 'Available')}
            className={item?.state ?? ''}
          >
            {x}
          </span>
        )
      })}
    </div>
  )
}
function Clock({ seconds }: { seconds: number }) {
  const [n, set] = useState(seconds)
  useEffect(() => {
    set(seconds)
    const timer = setInterval(() => set((x) => Math.max(0, x - 1)), 1000)
    return () => clearInterval(timer)
  }, [seconds])
  return (
    <span className="clock">
      <Clock3 size={15} />
      {Math.floor(n / 60)}:{String(n % 60).padStart(2, '0')}
    </span>
  )
}
function Passenger({ t, refresh }: { t: Ticket; refresh: () => void }) {
  const [mode, set] = useState('success'),
    [pending, load] = useState(false),
    [err, fail] = useState(''),
    [notice, note] = useState('')
  const info = service(t.run % 20000),
    stops = info.codes.map(nameOf)
  const open = ['HELD', 'WAITLISTED', 'PAYMENT_PENDING', 'CONFIRMED'].includes(t.status)
  async function action(pay: boolean) {
    load(true)
    fail('')
    note('')
    try {
      const result = await api<{ uncertain?: boolean }>(
        pay ? 'payments/simulate' : 'bookings/' + t.id + '/cancel',
        pay ? { mode, booking: t.id } : {},
      )
      if (result.uncertain) note('Simulated missing acknowledgment. Checking the booking record…')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      refresh()
      load(false)
    }
  }
  return (
    <article className="ticket">
      <div className="row">
        <b className="mono">{t.ref}</b>
        <em className={t.status}>{t.status}</em>
      </div>
      <h3>
        {stops[t.a]} → {stops[t.b]}
      </h3>
      <p>
        {info.no} · {dateOf(t.run)} · {t.passenger} · {t.qty} traveller{t.qty > 1 ? 's' : ''} ·{' '}
        {t.seats.map(seatName).join(', ') || 'No assigned seats'}
      </p>
      {t.remaining != null && <Clock seconds={t.remaining} />}
      {t.position && (
        <p>
          Queue #{t.position} · {t.waitSeconds}s elapsed · {t.compatible} compatible seats. {t.reason}.
        </p>
      )}
      {t.promoted && (
        <p>
          Promoted after {t.waitSeconds}s at {new Date(t.promoted).toLocaleTimeString()}.
        </p>
      )}
      {t.status === 'HELD' && (
        <>
          <Field name="Simulated payment">
            <select value={mode} onChange={(e) => set(e.target.value)}>
              {Object.entries({
                success: 'Successful',
                fail: 'Declined',
                delayed: 'Delayed · 5 s',
                duplicate: 'Duplicate callback',
                timeout: 'Timeout · reconcile in 3 s',
                lost: 'Lost response',
                late: 'After expiry · 125 s',
              }).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <button disabled={pending} className="primary wide" onClick={() => action(true)}>
            Simulate payment
            <ArrowRight size={16} />
          </button>
        </>
      )}
      {notice && <p>{notice}</p>}
      {err && <ErrorBox e={err} />}
      {open && (
        <button disabled={pending} onClick={() => action(false)} className="cancel">
          {t.status === 'CONFIRMED' ? 'Cancel and refund' : 'Cancel request'}
        </button>
      )}
      <details>
        <summary>Booking history</summary>
        {t.history.map((e) => (
          <p key={e.state}>
            {new Date(e.at).toLocaleTimeString()} · {e.state}
          </p>
        ))}
      </details>
    </article>
  )
}
function condition(inv: Inventory, s: Seat, span: Span) {
  const item = inv.allocations.find((x) => x.active && x.seat === s.id && overlaps(x, span.a, span.b))
  return item?.state
}
function extraGaps(inv: Inventory, s: Seat, codes: string[]) {
  const occupied = inv.allocations.filter((x) => x.active && x.seat === s.id)
  const bits = codes
    .slice(1)
    .map((_, i) => (occupied.some((x) => overlaps(x, i, i + 1)) ? '1' : '0'))
    .join('')
  return Math.max(0, (bits.match(/0+/g)?.length ?? 0) - 1)
}
export function Seats({ explore = false }: { explore?: boolean }) {
  const model = useRun(),
    inv = model.inv.data
  const { info, active: train } = model,
    codes = info.codes,
    stops = codes.map(nameOf)
  const [selected, update] = useState(() => ({ id: train.id, ...remembered(train.id, codes.length - 1) }))
  const span =
    selected.id === train.id ? { a: selected.a, b: selected.b } : remembered(train.id, codes.length - 1)
  const set = (s: Span) => {
    remember(train.id, s.a, s.b)
    update({ id: train.id, ...s })
  }
  const depart = info.start + info.offsets[span.a],
    arrive = info.start + info.arr[span.b]
  const [coach, change] = useState(1),
    [seat, pick] = useState(0),
    [qty, size] = useState(1),
    [pref, prefer] = useState('Any'),
    [alias, name] = useState('Traveller'),
    [algo, strategy] = useState('first')
  const [pending, load] = useState(false),
    [err, fail] = useState(''),
    [message, note] = useState('')
  const client = useQueryClient(),
    tickets = useData<Ticket[]>(explore ? '' : 'bookings', 2000)
  const refresh = () =>
    client.invalidateQueries({ predicate: (q) => /^(runs|bookings)/.test(String(q.queryKey[0])) })
  const seats = inv?.seats.filter((s) => s.coach === coach) ?? [],
    chosen = seats.find((s) => s.id === seat)
  const active = inv?.allocations.filter((x) => x.active) ?? []
  const occupied = (id: number) => active.filter((x) => id === x.seat)
  const clash = occupied(seat).find((s) => overlaps(s, span.a, span.b))
  const free = inv?.seats.filter((s) => !condition(inv, s, span)) ?? []
  const cols = seats.filter((s) => inv && !condition(inv, s, span))
  const ranked = free
    .map((s) => {
      const arr = occupied(s.id)
      const l = span.a - Math.max(0, ...arr.filter((x) => x.b <= span.a).map((x) => x.b))
      const r = Math.min(codes.length - 1, ...arr.filter((x) => x.a >= span.b).map((x) => x.a)) - span.b
      return {
        id: s.id,
        cost: algo === 'first' ? 0 : algo === 'best' ? l + r : (l + r + span.b - span.a) ** 2 - l * l - r * r,
      }
    })
    .sort((a, b) => a.cost - b.cost)
  async function hold() {
    load(true)
    fail('')
    note('')
    try {
      const t = await api<Ticket>('holds', {
        run: model.active?.id,
        ...span,
        qty,
        seat,
        pref,
        alias,
        algo,
        wait: true,
      })
      note(
        t.status === 'WAITLISTED'
          ? 'Added to the waitlist.'
          : t.status === 'HELD'
            ? 'Seat hold created. Complete the simulated payment.'
            : t.status,
      )
      pick(0)
      await refresh()
      document.getElementById('tickets')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    } catch (e) {
      fail((e as Error).message)
    } finally {
      load(false)
    }
  }
  const choose = (n: number) => {
    pick(n)
    fail('')
    note('')
  }
  return (
    <div className="wrap">
      <Head
        label={explore ? 'Segment analysis' : 'Reservation sandbox'}
        title={explore ? 'Inventory explorer' : 'Book a seat'}
      >
        {explore
          ? 'Inspect each leg, test a journey and compare the allocator’s first choice.'
          : 'Search by train or plan a route. All reservations and payments are simulated. Holds last two minutes.'}
      </Head>
      {model.error ? (
        <ErrorBox e={model.error} />
      ) : !inv ? (
        <p>Loading inventory…</p>
      ) : (
        <>
          <section className="panel filter">
            <Service
              {...model}
              choose={(id, a = 0, b = service(id % 20000).codes.length - 1) => {
                model.choose(id, a, b)
                update({ id, a, b })
                choose(0)
              }}
            />
            <Journey info={info} {...span} set={set} />
            <div className="scheduleBand">
              <b>
                {clock(depart)}
                {plus(depart)} &nbsp;{stops[span.a]}
              </b>
              <span>
                {duration(arrive - depart)} · {span.b - span.a} legs ·{' '}
                {Math.round(info.km[span.b] - info.km[span.a])} km
              </span>
              <b>
                {clock(arrive)}
                {plus(arrive)} &nbsp;{stops[span.b]}
              </b>
            </div>
          </section>
          <div className="cols wideLeft">
            <div className="panel">
              <div className="row">
                <h2>{explore ? 'Segment occupancy' : 'Select a seat'}</h2>
                <span className="chip">
                  {free.length} / {inv.seats.length} AVAILABLE
                </span>
              </div>
              <div className="tabs">
                {[1, 2, 3].map((c) => (
                  <button
                    key={c}
                    aria-pressed={coach === c}
                    onClick={() => {
                      change(c)
                      choose(0)
                    }}
                  >
                    C{c} · {free.filter((s) => s.coach === c).length} free
                  </button>
                ))}
              </div>
              <div className="legend">
                <span>Available</span>
                <span>Held</span>
                <span>Confirmed</span>
                <span>Selected</span>
                {explore && <span>Conflict</span>}
              </div>
              {explore ? (
                <div className="matrix" style={{ '--legs': codes.length - 1 } as React.CSSProperties}>
                  <div>
                    <small>Seat</small>
                    {codes.slice(0, -1).map((x, i) => (
                      <small key={i}>
                        {x}
                        <br />↓<br />
                        {codes[i + 1]}
                      </small>
                    ))}
                  </div>
                  {seats.map((s) => (
                    <button key={s.id} aria-pressed={s.id === seat} onClick={() => choose(s.id)}>
                      <b>{String(s.num).padStart(2, '0')}</b>
                      {codes.slice(0, -1).map((_, i) => {
                        const state = condition(inv, s, { a: i, b: i + 1 })
                        const sel = seat === s.id && overlaps(span, i, i + 1)
                        return (
                          <span
                            key={i}
                            className={(state ?? '') + (sel ? (state ? ' conflict' : ' picked') : '')}
                            title={
                              nameOf(codes[i]) + ' → ' + nameOf(codes[i + 1]) + ' · ' + (state ?? 'Available')
                            }
                          >
                            {sel && state ? '×' : state === 'CONFIRMED' ? '✓' : state ? '◷' : ''}
                          </span>
                        )
                      })}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="coach">
                  <svg viewBox="0 0 40 300" className="railSide" aria-hidden>
                    <path
                      d="M38 0Q0 19 1 54V246Q0 281 38 300M31 40V260"
                      stroke="currentColor"
                      opacity=".45"
                      strokeWidth="2"
                      fill="none"
                    />
                  </svg>
                  <div className="seatGrid">
                    {seats.map((s) => (
                      <button
                        key={s.id}
                        aria-pressed={seat === s.id}
                        aria-label={'Seat ' + s.num + ', ' + s.kind}
                        className={condition(inv, s, span) ?? ''}
                        onClick={() => choose(s.id)}
                      >
                        <Armchair size={22} />
                        {String(s.num).padStart(2, '0')}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <p className="hint">
                {cols.length} seats free in C{coach} for this journey.{' '}
                {explore
                  ? 'Each column is one station interval.'
                  : 'Select a busy seat to inspect the overlap or join its queue.'}
              </p>
              {explore && (
                <Metrics
                  items={[
                    ['Extra free gaps', seats.reduce((a, s) => a + extraGaps(inv, s, codes), 0)],
                    ['Active allocations', active.length],
                    ['Waiting', inv.queue.length],
                  ]}
                />
              )}
            </div>
            <div>
              <div className="panel">
                <div className="row">
                  <h2>{chosen ? seatName(chosen.id) : explore ? 'Allocation preview' : 'Auto-assign'}</h2>
                  {chosen && (
                    <button className="textLink" onClick={() => choose(0)}>
                      Clear
                    </button>
                  )}
                </div>
                {chosen && (
                  <>
                    <p>
                      {chosen.kind} ·{' '}
                      {clash
                        ? 'Conflict with ' + clash.ref + ' from ' + stops[clash.a] + ' to ' + stops[clash.b]
                        : 'Available for this journey'}
                    </p>
                    <Segments codes={codes} items={occupied(seat)} />
                    {inv.allocations
                      .filter((x) => x.seat === seat)
                      .map((x) => (
                        <div className="entry" key={x.ref}>
                          <b>
                            {codes[x.a]} → {codes[x.b]}
                          </b>
                          <em className={x.state}>{x.state}</em>
                          {x.remaining != null && <Clock seconds={x.remaining} />}
                        </div>
                      ))}
                    <p className="hint">
                      {
                        inv.queue.filter((x) => (!x.seat || x.seat === seat) && overlaps(x, span.a, span.b))
                          .length
                      }{' '}
                      overlapping waitlist entries · History includes active and recent bookings.
                    </p>
                  </>
                )}
                <Field name="Allocation strategy">
                  <select value={algo} onChange={(e) => strategy(e.target.value)}>
                    {Object.entries(algos).map(([k, v]) => (
                      <option value={k} key={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </Field>
                {explore ? (
                  <>
                    <ol className="steps">
                      <li>
                        Construct [{span.a}, {span.b}) for {stops[span.a]} → {stops[span.b]}.
                      </li>
                      <li>Exclude {inv.seats.length - free.length} seats with occupied segments.</li>
                      <li>
                        {algo === 'first'
                          ? 'Use ascending seat order.'
                          : algo === 'best'
                            ? 'Minimise unused space in the containing gap.'
                            : 'Minimise the loss in squared free gap lengths.'}
                      </li>
                      <li>
                        {ranked.length
                          ? 'First choice across all coaches is ' +
                            seatName(ranked[0].id) +
                            ' with cost ' +
                            ranked[0].cost +
                            '.'
                          : 'No compatible seat remains.'}
                      </li>
                    </ol>
                    <Link to="booking">Open booking engine</Link>
                  </>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      hold()
                    }}
                  >
                    <Field name="Fictional lead passenger">
                      <input required maxLength={40} value={alias} onChange={(e) => name(e.target.value)} />
                    </Field>
                    <div className="fields">
                      <Field name="Group size">
                        <select value={qty} onChange={(e) => size(+e.target.value)}>
                          {[1, 2, 3, 4, 5, 6].map((i) => (
                            <option key={i}>{i}</option>
                          ))}
                        </select>
                      </Field>
                      <Field name="Preference">
                        <select value={pref} onChange={(e) => prefer(e.target.value)}>
                          {['Any', 'Window', 'Aisle', 'Lower', 'Upper'].map((k) => (
                            <option key={k}>{k}</option>
                          ))}
                        </select>
                      </Field>
                    </div>
                    <p className="hint">
                      A selected seat stays in your group. Companions may sit in other coaches. If there’s no
                      fit, the whole group joins the queue.
                    </p>
                    <button className="primary wide" disabled={pending}>
                      <Armchair />
                      {pending
                        ? 'Submitting…'
                        : clash || free.length < qty
                          ? 'Join waitlist'
                          : 'Hold ' + (qty > 1 ? 'group' : 'seat')}
                    </button>
                    {err && <ErrorBox e={err} />}
                    {message && <p role="status">{message}</p>}
                  </form>
                )}
              </div>
              {!explore && (
                <div className="panel" id="tickets">
                  <h2>My reservations</h2>
                  {tickets.error && <ErrorBox e={tickets.error} />}
                  {!tickets.data?.length && <p>New holds and offers appear here.</p>}
                  {tickets.data?.map((t) => (
                    <Passenger key={t.ref} t={t} refresh={refresh} />
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
