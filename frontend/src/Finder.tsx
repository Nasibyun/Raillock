import { useMemo, useState, useEffect } from 'react'
import { ArrowLeftRight, Search, TrainFront, X, Star, Route } from 'lucide-react'
import {
  services,
  nameOf,
  locate,
  search,
  cities,
  matches,
  clock,
  plus,
  direct,
  transfer,
  duration,
  weekday,
  today,
  byStop,
  operates,
  type Leg,
  type ServiceInfo,
} from './network'
type Props = {
  now: number
  onPick: (t: ServiceInfo, leg?: Leg) => void
  close: () => void
  station?: string
  planner?: boolean
  favorites?: boolean
  date?: string
}
export function saved(): number[] {
  try {
    return JSON.parse(localStorage.rlStars || '[]')
  } catch {
    return []
  }
}
function stationMatches(q: string) {
  const input = q.toLowerCase().trim()
  const rank = (c: string) =>
    c.toLowerCase() === input
      ? 0
      : nameOf(c).toLowerCase() === input
        ? 1
        : nameOf(c).toLowerCase().startsWith(input)
          ? 2
          : 3
  return cities.filter((c) => matches(c, q)).sort((a, b) => rank(a) - rank(b))
}
function City({ code, set, label }: { code: string; set: (v: string) => void; label: string }) {
  const [q, query] = useState(''),
    [open, show] = useState(false)
  const list = useMemo(() => stationMatches(q), [q])
  function choose(c: string) {
    set(c)
    show(false)
    query('')
  }
  return (
    <div className="cityPick">
      <label>
        {label}
        <input
          value={open ? q : nameOf(code)}
          placeholder={nameOf(code)}
          onFocus={() => {
            show(true)
            query('')
          }}
          onClick={() => show(true)}
          onBlur={() => show(false)}
          onChange={(e) => {
            query(e.target.value)
            show(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && list.length) {
              choose(list[0])
              e.currentTarget.blur()
            }
          }}
        />
      </label>
      {open && (
        <div className="cityOptions">
          {list.slice(0, 75).map((c) => (
            <button key={c} onPointerDown={(e) => e.preventDefault()} onClick={() => choose(c)}>
              {nameOf(c)}
              <small>{c}</small>
            </button>
          ))}
          {!list.length && <p>Try a city or station code.</p>}
        </div>
      )}
    </div>
  )
}
export default function Finder({ now, onPick, close, station, planner, favorites, date }: Props) {
  const [mode, tab] = useState(favorites ? 2 : planner ? 1 : 0),
    [q, query] = useState(station ? nameOf(station) : ''),
    [from, start] = useState(station || 'NDLS'),
    [to, end] = useState('MMCT'),
    [only, running] = useState(false)
  const [board, at] = useState(station || '')
  const suggested = useMemo(() => (q.length >= 2 ? stationMatches(q).slice(0, 4) : []), [q])
  const stars = saved()
  const [cap, more] = useState(45)
  useEffect(() => more(45), [mode, q, from, to, only])
  const dow = weekday(date || today())
  const departures = useMemo(() => {
    if (!board) return []
    return (byStop.get(board) ?? [])
      .flatMap((t) => {
        const a = t.codes.indexOf(board),
          b = t.codes.length - 1
        if (a === b) return []
        const mins = t.start + t.offsets[a]
        let d = Math.ceil((now - mins) / 1440)
        while (!operates(t, dow + d)) d++
        return [{ t, a, b, start: mins + d * 1440, end: t.start + t.arr[b] + d * 1440 }]
      })
      .sort((a, b) => a.start - b.start)
  }, [board, Math.floor(now), dow])
  const trains = useMemo(
    () =>
      services.filter((t) =>
        mode === 2 ? stars.includes(t.number) : search(t, q) && (!only || locate(t, now, dow).active),
      ),
    [mode, q, only, Math.floor(now / 5)],
  )
  const options = useMemo(() => direct(from, to), [from, to])
  const connection = useMemo(
    () => (mode === 1 && !options.length && from !== to ? transfer(from, to) : []),
    [mode, from, to, options],
  )
  const legs = mode === 0 && board ? departures : options.length ? options : connection
  function row(t: ServiceInfo, leg?: Leg) {
    const a = leg?.a ?? 0,
      b = leg?.b ?? t.codes.length - 1,
      dep = leg?.start ?? t.start,
      arr = leg?.end ?? t.start + t.arr[b]
    return (
      <button className="trainRow" key={t.number + '-' + a} onClick={() => onPick(t, leg)}>
        <span>
          <b>{t.name}</b>
          <small>{t.no}</small>
        </span>
        <span>
          {nameOf(t.codes[a])} → {nameOf(t.codes[b])}
        </span>
        <span>
          <time>
            {clock(dep)}
            {plus(dep)} – {clock(arr)}
            {plus(arr)}
          </time>
          {!leg && locate(t, now, dow).active ? <i>Running</i> : <small>{duration(arr - dep)}</small>}
        </span>
      </button>
    )
  }
  return (
    <section
      className="finder"
      aria-label="Find a train"
      onKeyDown={(e) => {
        if (e.key === 'Escape') close()
      }}
    >
      <div className="row">
        <h2>Find a train</h2>
        <button className="square" aria-label="Close search" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <div className="findtabs">
        {['Search', 'Plan trip', 'Saved'].map((x, i) => (
          <button
            key={x}
            aria-pressed={mode === i}
            onClick={() => {
              tab(i)
              at('')
            }}
          >
            {[<Search key="s" />, <Route key="r" />, <Star key="f" />][i]}
            {x}
          </button>
        ))}
      </div>
      {mode === 1 ? (
        <>
          <div className="cityFields">
            <City label="From" code={from} set={start} />
            <button
              className="square"
              aria-label="Swap stations"
              onClick={() => {
                start(to)
                end(from)
              }}
            >
              <ArrowLeftRight size={16} />
            </button>
            <City label="To" code={to} set={end} />
          </div>
          <p>
            {from === to
              ? 'Choose two different stations.'
              : options.length
                ? options.length + ' direct services'
                : connection.length
                  ? 'Suggested connection · ' +
                    duration(connection.at(-1)!.end - connection[0].start) +
                    '. Book each leg separately.'
                  : 'No route found.'}
          </p>
        </>
      ) : mode === 0 ? (
        <>
          <input
            className="findq"
            aria-label="Search network"
            autoFocus
            placeholder="Train, city, code or number"
            value={q}
            onChange={(e) => {
              query(e.target.value)
              at('')
            }}
          />
          {board ? (
            <div className="stationTitle">
              <b>{board} · Departures</b>
              <button
                onClick={() => {
                  start(board)
                  tab(1)
                  at('')
                }}
              >
                Plan from here →
              </button>
            </div>
          ) : (
            !!suggested.length && (
              <div className="suggest">
                {suggested.map((c) => (
                  <button
                    key={c}
                    onClick={() => {
                      at(c)
                      query(nameOf(c))
                      more(45)
                    }}
                  >
                    {nameOf(c)} · {c}
                  </button>
                ))}
              </div>
            )
          )}
          {!board && (
            <div className="row findCount">
              <span>{trains.length} services</span>
              <label>
                <input type="checkbox" checked={only} onChange={(e) => running(e.target.checked)} /> Running
                now
              </label>
            </div>
          )}
        </>
      ) : (
        <p>{trains.length ? 'Your saved trains' : 'Use the star on a train to save it here.'}</p>
      )}
      <div className="findList" key={[q, mode, from, to, only, board].join('-')}>
        {mode === 1 || (mode === 0 && board)
          ? legs.slice(0, cap).map((x) => row(x.t, x))
          : trains.slice(0, cap).map((t) => row(t))}
        {(mode === 1 || (mode === 0 && board) ? legs : trains).length > cap && (
          <button className="moreTrains" onClick={() => more(cap + 60)}>
            Load more
          </button>
        )}
        {mode === 0 && board && !legs.length && <p>No departures here. This is a terminal stop.</p>}
        {mode === 0 && !board && !trains.length && (
          <p>No matches. Try a station like Panipat or a number like 12952.</p>
        )}
      </div>
      <div className="findFoot">
        <TrainFront size={14} /> Simulated timetable · +1 means the next day
      </div>
    </section>
  )
}
