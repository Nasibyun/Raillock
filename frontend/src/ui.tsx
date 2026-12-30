import { applyTheme, savedMode, type Mode } from './theme'
import { useLayoutEffect, useRef } from 'react'
import { Search, Radar, Tickets, Boxes, Activity, FlaskConical, ChartColumn, BookOpen } from 'lucide-react'
import Finder from './Finder'
import { nameOf, clock, plus, shift, runsFor, type ServiceInfo } from './network'
import { useState, type ReactNode } from 'react'
import { ArrowRight, ChevronDown, Menu, Clock3, Moon, Sun, X, RefreshCw, TrainFront } from 'lucide-react'
import { useHealth, type Event, type Train, type Span } from './data'
import { SymbolMark } from './Express'
export const nav = [
  ['', 'Train radar'],
  ['booking', 'Book seats'],
  ['inventory', 'Inventory'],
  ['control', 'Control room'],
  ['simulation', 'Simulation lab'],
  ['guide', 'How it works'],
  ['failure', 'Failure lab'],
  ['benchmarks', 'Benchmarks'],
]
const NavIcon = ({ type: Icon }: { type: any }) => <Icon size={17} />
export function Header({ page }: { page: string }) {
  const [menu, set] = useState(false),
    [mode, setMode] = useState(savedMode)
  useLayoutEffect(() => {
    const sync = () => applyTheme(mode)
    sync()
    if (mode !== 'auto') return
    let timer: number
    const schedule = () => {
      window.clearTimeout(timer)
      sync()
      timer = window.setTimeout(schedule, 60000 - Date.now() % 60000)
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [mode])
  const health = useHealth()
  const icons: Record<string, any> = {
    '': Radar,
    booking: Tickets,
    inventory: Boxes,
    control: Activity,
    simulation: FlaskConical,
    benchmarks: ChartColumn,
    guide: BookOpen,
  }
  const links = nav.map(([slug, name]) => (
    <a key={slug} onClick={() => set(false)} className={page === slug ? 'current' : ''} href={'#/' + slug}>
      {icons[slug] && <NavIcon type={icons[slug]} />}
      {name}
    </a>
  ))
  return (
    <header>
      <div className="wrap top">
        <a className="brand" href="#/" onClick={() => set(false)}>
          <SymbolMark />
          RailLock
        </a>
        <nav>
          {links.slice(0, 5)}
          {links.length > 5 && (
            <button
              onClick={() => set(!menu)}
              aria-expanded={menu}
              className={nav.slice(5).some((n) => n[0] === page) ? 'current' : ''}
            >
              More <ChevronDown size={15} />
            </button>
          )}
        </nav>
        <div className="flex items-center gap-4">
          <span className={'live ' + (health.error ? 'off' : '')}>
            <i />
            {health.error ? 'Offline' : health.data ? 'System online' : 'Connecting'}
          </span>
          <label className="icon themePicker" title="Theme · Automatic follows 6 AM–6 PM IST daylight hours">
            {mode === 'auto' ? <Clock3 /> : mode === 'light' ? <Sun /> : <Moon />}
            <select
              aria-label="Switch theme"
              value={mode}
              onChange={(e) => {
                const value = e.target.value as Mode
                localStorage.setItem('railMode', value)
                setMode(value)
              }}
            >
              <option value="auto">Auto · 6 AM–6 PM IST</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <button className="hamb" aria-label="Navigation" onClick={() => set(!menu)}>
            {menu ? <X /> : <Menu />}
          </button>
        </div>
        {menu && (
          <>
            <div className="scrim" onClick={() => set(false)} />
            <div className="menu">{links}</div>
          </>
        )}
      </div>
    </header>
  )
}
export const ErrorBox = ({ e }: { e: unknown }) => (
  <div className="alert" role="alert">
    {e instanceof Error ? e.message : String(e)}{' '}
    <button onClick={() => location.reload()}>
      <RefreshCw size={15} /> Retry
    </button>
  </div>
)
export const Head = ({ label, title, children }: { label: string; title: string; children?: ReactNode }) => (
  <div className="head">
    <div className="kicker">{label}</div>
    <h1>{title}</h1>
    <p>{children}</p>
  </div>
)
export const Field = ({ name, children }: { name: string; children: ReactNode }) => (
  <label className="field">
    {name}
    {children}
  </label>
)
export const Metrics = ({ items }: { items: [string, ReactNode][] }) => (
  <div className="metrics">
    {items.map(([k, v]) => (
      <div key={k}>
        <small>{k}</small>
        <strong>{v}</strong>
      </div>
    ))}
  </div>
)
export function Service({
  trains,
  active,
  choose,
  base,
  info,
}: {
  trains: Train[]
  active: Train
  choose: (id: number, a?: number, b?: number) => void
  base: string
  info: ServiceInfo
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, show] = useState(false)
  return (
    <div className="fields serviceFields">
      <Field name="Origin date">
        <select value={active.id} onChange={(e) => choose(+e.target.value)}>
          {trains.map((t) => (
            <option key={t.id} value={t.id}>
              {new Date(t.date).toLocaleDateString('en-GB', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                timeZone: 'UTC',
              })}
            </option>
          ))}
        </select>
      </Field>
      <div className="field">
        Train
        <button
          className="picker"
          onClick={() => {
            show(true)
            dialog.current?.showModal()
          }}
        >
          <Search size={16} />
          <span>
            {info.no} · {info.name}
          </span>
        </button>
      </div>
      <dialog className="findDialog" ref={dialog} onClose={() => show(false)}>
        {open && (
          <Finder
            now={810}
            planner
            close={() => dialog.current?.close()}
            onPick={(t, leg) => {
              const offset = leg ? Math.floor((leg.start - t.start - t.offsets[leg.a]) / 1440) : 0
              const dates = runsFor(t, base)
              const day = dates.find((x) => x.date === shift(base, offset)) ?? dates[0]
              choose(day.id, leg?.a, leg?.b)
              dialog.current?.close()
            }}
          />
        )}
      </dialog>
    </div>
  )
}
export function Journey({
  a,
  b,
  set,
  info,
}: {
  info: ServiceInfo
  a: number
  b: number
  set: (s: Span) => void
}) {
  return (
    <div className="fields">
      <Field name="From">
        <select value={a} onChange={(e) => set({ a: +e.target.value, b: Math.max(b, +e.target.value + 1) })}>
          {info.codes.slice(0, -1).map((s, i) => (
            <option value={i} key={i}>
              {nameOf(s)} · {clock(info.start + info.offsets[i])}
              {plus(info.start + info.offsets[i])}
            </option>
          ))}
        </select>
      </Field>
      <Field name="To">
        <select value={b} onChange={(e) => set({ a, b: +e.target.value })}>
          {info.codes.map(
            (s, i) =>
              i > a && (
                <option value={i} key={i}>
                  {nameOf(s)} · {clock(info.start + info.arr[i])}
                  {plus(info.start + info.arr[i])}
                </option>
              ),
          )}
        </select>
      </Field>
    </div>
  )
}
export function Feed({ events, codes }: { codes: string[]; events: Event[] }) {
  return (
    <div className="scroll">
      {events.length === 0 ? (
        <p>No published transactions for this service.</p>
      ) : (
        events.map((e) => (
          <div key={e.id} className="event">
            <time>{new Date(e.at).toLocaleTimeString('en-GB')}</time>
            <b>{e.ref}</b>
            <span>
              {codes[e.a]} → {codes[e.b]}
            </span>
            <em className={e.status}>{e.status}</em>
          </div>
        ))
      )}
    </div>
  )
}
export function Footer() {
  return (
    <footer>
      <div className="wrap flex flex-wrap items-center justify-between gap-3">
        <span className="flex gap-2 items-center">
          <TrainFront size={17} /> RailLock · Independent engineering project
        </span>
        <span>Synthetic inventory only</span>
      </div>
    </footer>
  )
}
export const Link = ({ to, children }: { to: string; children: ReactNode }) => (
  <a className="textLink" href={'#/' + to}>
    {children}
    <ArrowRight size={17} />
  </a>
)
