import licences from './rail-notices.txt?raw'
import { useState, useEffect, useMemo, useRef } from 'react'
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  Search,
  Star,
  TrainFront,
  Radio,
  Armchair,
  Route,
  X,
  Bookmark,
  CalendarDays,
} from 'lucide-react'
import { getFleet } from './atlas'
import {
  service,
  services,
  places,
  today,
  shift,
  weekday,
  locate,
  clock,
  nameOf,
  duration,
  plus,
  runsFor,
  remember,
  remembered,
  type ServiceInfo,
  type Leg,
} from './network'
import { useData, overlaps, type Inventory } from './data'
import MapView from './MapView'
import Finder, { saved } from './Finder'
import { Panorama } from './Panorama'
function Credits({ close }: { close: () => void }) {
  return (
    <section className="finder credit">
      <div className="row">
        <h2>About the radar</h2>
        <button onClick={close} aria-label="Close credits">
          <X size={18} />
        </button>
      </div>
      <p>
        RailLock animates a fixed timetable from 20 December 2026. Positions are estimated along mapped
        tracks, with straight connections on missing legs. Markers are thinned at lower zoom levels. For
        overlapping daily runs the radar shows the most recent departure per service number.
      </p>
      <p>
        The time control replays one day in IST. Adjusting it leaves reservation hold timers unchanged. Select
        an available origin date before booking. All seats, transactions and payments are fictional.
      </p>
      <p>
        Railway data adapted from{' '}
        <a href="https://github.com/CodeSarthak/trainradar" target="_blank" rel="noreferrer">
          TrainRadar by Sarthak Aggarwal
        </a>
        . © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> via Geofabrik,{' '}
        <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</a>. Timetable derived from
        pjay-in’s Indian Railways Delays archive under{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> and regional feeds. Basemap from
        Natural Earth via QGIS.
      </p>
      <p>
        See the network folder in the ZIP for original files, transformations and additional credits. For
        exploration only. Verify actual departures with the operator.
      </p>
      <details>
        <summary>Sources and licences</summary>
        <pre>{licences}</pre>
      </details>
    </section>
  )
}
const fmt = (n: number) => n.toLocaleString('en-US')
export default function Radar() {
  const [wide, setWide] = useState(false)
  const calendar = useData<{ start: string }>('calendar', 60000),
    base = calendar.data?.start || today()
  const [t, pick] = useState(() => service(+localStorage.rlRun % 20000)),
    [now, tick] = useState(() =>
      t.number === 104 ? 21 * 60 + 6 : Math.min(1439, t.start + Math.min(30, t.arr.at(-1)! * 0.18)),
    )
  const [playing, play] = useState(!matchMedia('(prefers-reduced-motion: reduce)').matches),
    [speed, rate] = useState(60)
  const [finder, show] = useState(false),
    [station, stationAt] = useState(''),
    [focus, zoom] = useState(false),
    [filter, layer] = useState('all')
  const [expanded, expand] = useState(false),
    [sheet, lift] = useState(false),
    [stars, save] = useState(saved),
    [credit, about] = useState(false)
  const dates = runsFor(t, base),
    [run, choose] = useState(Number(localStorage.rlRun) || 0),
    active = dates.find((x) => x.id === run) ?? dates[0]
  const [tripDay, skip] = useState(0)
  const [segment, range] = useState(() => remembered(run, t.codes.length - 1))
  const span = segment.b >= t.codes.length ? { a: 0, b: t.codes.length - 1 } : segment
  const dow = weekday(active.date) + tripDay,
    z = locate(t, now, dow, tripDay),
    lastDay = Math.floor((t.start + t.arr.at(-1)!) / 1440)
  const fleet = useMemo(() => getFleet(now, dow, filter), [now, dow, filter])
  const inventory = useData<Inventory>(calendar.data ? 'runs/' + active.id + '/inventory' : '', 6000)
  const free = inventory.data?.seats.filter(
    (s) =>
      !inventory.data!.allocations.some((a) => a.active && a.seat === s.id && overlaps(a, span.a, span.b)),
  ).length
  const fav = stars.includes(t.number)
  const timeline = useRef<HTMLDivElement>(null)
  function search(c = '') {
    setWide(false)
    stationAt(c)
    show(true)
    about(false)
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        show(false)
        about(false)
        lift(false)
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        search()
      }
    }
    window.addEventListener('keydown', keys)
    return () => {
      window.removeEventListener('keydown', keys)
    }
  }, [])
  useEffect(() => {
    if (!playing || finder || credit) return
    let last = performance.now()
    const id = setInterval(() => {
      const next = performance.now(),
        delta = Math.min(next - last, 1000)
      last = next
      tick((m) => Math.min(1439.99, m + (delta * speed) / 60000))
    }, 250)
    return () => clearInterval(id)
  }, [speed, playing, finder, credit])
  useEffect(() => {
    if (now >= 1439.99) {
      tick(0)
      skip((d) => (d < lastDay ? d + 1 : 0))
    }
  }, [now, lastDay])
  useEffect(() => {
    if (expanded && timeline.current) timeline.current.scrollTop = Math.max(0, z.next - 2) * 46
  }, [expanded, t])
  function select(x: ServiceInfo, leg?: Leg) {
    const dd = leg ? Math.floor((leg.start - x.start - x.offsets[leg.a]) / 1440) : 0
    const list = runsFor(x, base),
      date = list.find((r) => r.date === shift(base, dd)) ?? list[0]
    const a = leg?.a ?? 0,
      b = leg?.b ?? x.codes.length - 1
    range({ a, b })
    remember(date.id, a, b)
    pick(x)
    choose(date.id)
    const chosen = locate(x, now, dow)
    const departure = x.start + x.offsets[a]
    let instant = leg
      ? departure
      : chosen.active
        ? now - chosen.origin * 1440
        : x.start + Math.min(50, x.arr.at(-1)! * 0.16)
    skip(Math.floor(instant / 1440))
    tick(instant % 1440)
    zoom(true)
    show(false)
    expand(false)
    lift(false)
  }
  function book() {
    remember(active.id, span.a, span.b)
    location.hash = '/booking'
  }
  const origin = t.start + t.offsets[span.a],
    arrival = t.start + t.arr[span.b],
    next = z.active || z.arrived ? z.next : 0
  const when = clock(t.start + (z.dwell ? t.offsets[next] : t.arr[next]))
  const status = z.arrived ? 'Arrived' : z.active ? (z.dwell ? 'Departing from' : 'En route') : 'Scheduled'
  const remaining = z.arrived
    ? 'Journey complete'
    : z.active
      ? (z.dwell ? 'Departs in ' : 'In ') + duration(z.eta)
      : 'In ' + duration(z.eta)
  return (
    <div className={wide ? 'radar wideMap' : 'radar'}>
      <h1 className="sr-only">RailLock train radar</h1>
      <MapView
        {...{ t, now, dow, tripDay, fleet, filter, select }}
        wide={wide}
        setWide={setWide}
        focused={focus}
        setFilter={layer}
        station={search}
      />
      <div className="mapStats">
        <span>
          <Radio size={16} />
          <b>{fmt(filter === 'solo' ? +z.active : fleet.length)}</b> running
        </span>
        <span>
          <b>{fmt(services.length)}</b> trains
        </span>
        <span>
          <b>{fmt(Object.keys(places).length)}</b> stations
        </span>
      </div>
      <div className="searchDock">
        <button onClick={() => search()}>
          <Search size={19} />
          Search trains or stations <kbd>Ctrl K</kbd>
        </button>
        <button
          title="Find trains and saved services"
          aria-label="Saved trains"
          onClick={() => search('@saved')}
        >
          <Bookmark size={19} />
        </button>
      </div>
      {finder ? (
        <Finder
          now={now}
          date={active.date}
          station={station === '@saved' ? '' : station}
          favorites={station === '@saved'}
          close={() => show(false)}
          onPick={select}
        />
      ) : credit ? (
        <Credits close={() => about(false)} />
      ) : (
        <aside className={'trainCard' + (sheet ? ' sheetOpen' : '')}>
          <button
            className="mobileHandle"
            onClick={() => lift(!sheet)}
            aria-label={sheet ? 'Collapse train' : 'Expand train'}
          >
            {sheet ? <ChevronDown /> : <ChevronUp />}
          </button>
          <div className="visual">
            <Panorama />
            <span className="typeBadge">
              <TrainFront size={14} />
              {t.no}
            </span>
            <button
              className="favorite"
              aria-label={fav ? 'Remove saved train' : 'Save train'}
              aria-pressed={fav}
              onClick={() => {
                const list = fav ? stars.filter((n) => n !== t.number) : [...stars, t.number]
                save(list)
                localStorage.rlStars = JSON.stringify(list)
              }}
            >
              <Star size={18} fill={fav ? 'currentColor' : 'none'} />
            </button>
          </div>
          <div className="trainText">
            <div className="trainTitle" onClick={() => lift(!sheet)}>
              <h2>{t.name}</h2>
              <span className={'status' + (z.active ? ' moving' : '')}>
                <i />
                {status}
              </span>
            </div>
            <div className="endpoints">
              <div>
                <b>
                  {clock(origin)}
                  {plus(origin)}
                </b>
                <span>{nameOf(t.codes[span.a])}</span>
              </div>
              <div className="travel">
                <span>{duration(arrival - origin)}</span>
                <div>
                  <i />
                  <TrainFront size={14} />
                  <i />
                </div>
              </div>
              <div>
                <b>
                  {clock(arrival)}
                  {plus(arrival)}
                </b>
                <span>{nameOf(t.codes[span.b])}</span>
              </div>
            </div>
            <div className="nextStop">
              <div className="row">
                <span>
                  {z.arrived
                    ? 'Terminus'
                    : z.dwell
                      ? 'Departing from'
                      : z.active
                        ? 'Next stop'
                        : 'Departs from'}
                </span>
                <small>{remaining}</small>
              </div>
              <div className="row">
                <b>{nameOf(t.codes[next])}</b>
                <time>{when}</time>
              </div>
              <div className="lineMeter">
                <i style={{ width: z.progress * 100 + '%' }} />
              </div>
              <div className="row">
                <span>
                  {fmt(Math.round(z.km))} of {fmt(Math.round(t.km.at(-1)!))} km
                </span>
                <span>{Math.floor(z.progress * 100)}%</span>
              </div>
            </div>
            <button
              className="routeToggle"
              aria-expanded={expanded}
              onClick={() => {
                expand(!expanded)
                lift(true)
              }}
            >
              <Route size={16} />
              Route & stops <span>{t.codes.length}</span>
              {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {expanded && (
              <div className="timetable" ref={timeline}>
                {t.codes.map((c, i) => (
                  <button
                    key={i}
                    className={i === next ? 'upcoming' : i < next ? 'passed' : ''}
                    onClick={() => {
                      skip(Math.floor((t.start + t.arr[i]) / 1440))
                      tick((t.start + t.arr[i]) % 1440)
                      play(false)
                    }}
                  >
                    <i />
                    <span>
                      {nameOf(c)}
                      <small>
                        {c} · {Math.round(t.km[i])} km
                      </small>
                    </span>
                    <time>
                      {clock(t.start + t.arr[i])}
                      {plus(t.start + t.arr[i])}
                    </time>
                  </button>
                ))}
              </div>
            )}
            <div className="bookDate">
              <label>
                <CalendarDays size={15} />
                <select
                  aria-label="Origin date"
                  value={active.id}
                  onChange={(e) => {
                    choose(+e.target.value)
                    remember(+e.target.value, span.a, span.b)
                  }}
                >
                  {dates.map((d) => (
                    <option value={d.id} key={d.id}>
                      {new Date(d.date).toLocaleDateString('en-GB', {
                        weekday: 'short',
                        day: 'numeric',
                        month: 'short',
                        timeZone: 'UTC',
                      })}
                    </option>
                  ))}
                </select>
              </label>
              <span role="status">
                {calendar.error || inventory.error
                  ? 'Seat data unavailable'
                  : free === undefined
                    ? 'Checking seats…'
                    : free + ' seats free'}
              </span>
            </div>
            <button className="reserve" onClick={book}>
              <Armchair size={18} />
              Book seats
              <ArrowRight size={17} />
            </button>
          </div>
        </aside>
      )}
      <div className="transport">
        <button
          className="playback"
          aria-label={playing ? 'Pause radar' : 'Play radar'}
          onClick={() => play(!playing)}
        >
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
        <div className="simTime">
          <small>SIMULATED</small>
          <time>
            {clock(now)} <span>IST</span>
          </time>
        </div>
        <input
          aria-label="Simulation time"
          type="range"
          min="0"
          max="1439"
          step="1"
          value={Math.floor(now)}
          style={{
            background:
              'linear-gradient(to right,var(--aqua) ' + now / 14.4 + '%,var(--railLine) ' + now / 14.4 + '%)',
          }}
          onChange={(e) => {
            tick(+e.target.value)
            play(false)
          }}
        />
        {lastDay > 0 && (
          <button
            className="daySwitch"
            title="Change journey day"
            onClick={() => skip((tripDay + 1) % (lastDay + 1))}
          >
            Day {tripDay + 1}
          </button>
        )}
        <select aria-label="Playback speed" value={speed} onChange={(e) => rate(+e.target.value)}>
          {[1, 30, 60, 180, 600].map((n) => (
            <option key={n} value={n}>
              {n}×
            </option>
          ))}
        </select>
      </div>
      <button
        className="attribution"
        onClick={() => {
          about(true)
          show(false)
        }}
      >
        © OpenStreetMap · TrainRadar · Data info
      </button>
    </div>
  )
}
