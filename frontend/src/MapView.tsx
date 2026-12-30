import { useRef, useState, useLayoutEffect, useMemo, useEffect } from 'react'
import {
  Plus,
  Minus,
  LocateFixed,
  Scan,
  Route,
  Layers,
  Check,
  Maximize2,
  Minimize2,
  TrainFront,
  MapPin,
} from 'lucide-react'
import { type ServiceInfo, locate, places, nameOf, service, clock } from './network'
import { position, project, type View, type Fleet } from './atlas'
import { TrackLayer, StationLayer, VehicleLayer, arrange, pickFleet, fontsReady } from './VectorMap'
type Props = {
  t: ServiceInfo
  now: number
  dow: number
  tripDay: number
  fleet: Fleet
  filter: string
  setFilter: (s: string) => void
  select: (t: ServiceInfo) => void
  station: (code: string) => void
  wide: boolean
  setWide: (on: boolean) => void
  focused: boolean
}
function layout(w: number, h: number, wide = false): View {
  const mobile = w < 741,
    pad = mobile || wide ? 0 : Math.min(384, w * 0.32) + 40
  const bottom = wide ? 34 : mobile ? 228 : 84,
    top = wide ? 34 : mobile ? 76 : 45
  const x = pad + (w - pad) * 0.5,
    y = top + (h - bottom - top) * 0.5
  const s = Math.max(7, Math.min((w - pad - 40) / 28, (h - bottom - top) / 28))
  return { w, h, x, y, s, lon: 82, lat: 21.35, wide }
}
function fit(t: ServiceInfo, v: View) {
  const x = t.codes.map((c) => places[c].lon),
    y = t.codes.map((c) => places[c].lat)
  const width = Math.max(...x) - Math.min(...x),
    height = Math.max(...y) - Math.min(...y)
  return {
    ...v,
    lon: Math.min(...x) + width / 2,
    lat: Math.min(...y) + height / 2,
    s: Math.min(3600, (v.s * 20) / Math.max(width, height, 0.2)),
  }
}
type Target = { station?: string; train?: number }
function identify(element: EventTarget | null): Target | undefined {
  if (!(element instanceof Element)) return
  const tag = element.closest<SVGElement>('[data-train],[data-station]')
  if (tag?.dataset.train) return { train: Number(tag.dataset.train) }
  if (tag?.dataset.station) return { station: tag.dataset.station }
}
export function zoomAt(o: View, factor: number, x = o.x, y = o.y) {
  const s = Math.min(7000, Math.max(layout(o.w, o.h, o.wide).s * 0.78, o.s * factor))
  const d = 1 / o.s - 1 / s
  return { ...o, s, lon: o.lon + ((x - o.x) * d) / 0.93, lat: o.lat - (y - o.y) * d }
}
function pan(o: View, dx: number, dy: number) {
  return {
    ...o,
    lon: Math.min(101, Math.max(64, o.lon - dx / o.s / 0.93)),
    lat: Math.min(38, Math.max(4, o.lat + dy / o.s)),
  }
}
function scaleMark(v: View) {
  const kmPerPixel = 111.2 / v.s
  const km = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].filter((d) => d / kmPerPixel < 100).pop() || 0.5
  return (
    <div className="scaleBar">
      <span style={{ width: km / kmPerPixel }} />
      {km < 1 ? '500 m' : km + ' km'}
    </div>
  )
}
function MapTip({
  tip,
  selectedDay,
  v,
  now,
  dow,
}: {
  selectedDay?: number
  tip: Target & { x: number; y: number; header: number }
  v: View
  now: number
  dow: number
}) {
  const t = tip.train ? service(tip.train) : null
  const z = t ? locate(t, now, dow, selectedDay) : null
  // A browser pinch anchored outside the map may magnify the whole page.
  const viewport = window.visualViewport
  const scale = Math.min(1, 1.35 / (viewport?.scale || 1))
  const width = 252,
    w = width * scale
  const left = viewport?.offsetLeft || 0
  const right = left + (viewport?.width || v.w)
  const top = Math.max(0, (viewport?.offsetTop || 0) - tip.header)
  const x = Math.max(left + 6, Math.min(tip.x + 16 + w < right ? tip.x + 16 : tip.x - w - 16, right - w - 6))
  const y = tip.y > top + 76 * scale ? tip.y - 74 * scale : tip.y + 18 * scale
  return (
    <div
      className="mapTip"
      style={{ left: x, top: y, width, transformOrigin: 'top left', transform: 'scale(' + scale + ')' }}
    >
      {t && z ? (
        <>
          <div>
            <TrainFront size={14} />
            <b>{t.no}</b>
            <strong>{t.name}</strong>
          </div>
          <span>
            {z.arrived ? 'Arrived' : !z.active ? 'From' : z.dwell ? 'At' : 'Next'} ·{' '}
            {nameOf(t.codes[z.active || z.arrived ? z.next : 0])} ·{' '}
            {clock(t.start + (z.active || z.arrived ? t.arr[z.next] : 0))}
          </span>
        </>
      ) : (
        <>
          <div>
            <MapPin size={14} />
            <b>{tip.station}</b>
            <strong>{nameOf(tip.station!)}</strong>
          </div>
          <span>Open departures</span>
        </>
      )}
    </div>
  )
}
export default function MapView({
  t,
  now,
  dow,
  tripDay,
  fleet,
  filter,
  setFilter,
  select,
  station,
  wide,
  setWide,
  focused,
}: Props) {
  const ref = useRef<SVGSVGElement>(null)
  const pointers = useRef(new Map<number, number[]>()),
    moved = useRef(0),
    pressed = useRef<Target | undefined>(undefined)
  const [tip, hover] = useState<Target & { x: number; y: number; header: number }>(),
    [v, set] = useState(() => layout(window.innerWidth, window.innerHeight - 68, wide)),
    [layers, toggle] = useState(false)
  const home = useMemo(() => layout(v.w, v.h, wide), [v.w, v.h, wide])
  const previous = useRef(t),
    wasFocused = useRef(focused)
  const [loaded, ready] = useState(false)
  useEffect(() => {
    document.fonts.ready.then(() => {
      fontsReady()
      ready(true)
    })
  }, [])
  useLayoutEffect(() => {
    const resize = (width: number, height: number) => {
      set((o) => {
        const w = Math.round(width),
          h = Math.round(height)
        if (!w || !h || (o.w === w && o.h === h && o.wide === wide)) return o
        const n = layout(w, h, wide),
          prior = layout(o.w, o.h, o.wide)
        return { ...n, lon: o.lon, lat: o.lat, s: Math.min(7000, (n.s * o.s) / prior.s) }
      })
    }
    const el = ref.current!
    resize(el.clientWidth, el.clientHeight)
    const observer = new ResizeObserver(([r]) => resize(r.contentRect.width, r.contentRect.height))
    observer.observe(el)
    return () => observer.disconnect()
  }, [wide])
  useLayoutEffect(() => {
    if (focused && (previous.current !== t || !wasFocused.current)) {
      set(fit(t, home))
      hover(undefined)
    }
    previous.current = t
    wasFocused.current = focused
  }, [t, focused, home])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        toggle(false)
        hover(undefined)
        if (wide) setWide(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [wide, setWide])
  useEffect(() => {
    const el = ref.current!
    let pending = 0,
      dx = 0,
      x = 0,
      y = 0
    function wheel(e: WheelEvent) {
      if (!e.deltaY) return
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      hover(undefined)
      x = e.clientX - rect.left
      y = e.clientY - rect.top
      dx -=
        e.deltaY *
        (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1) *
        (e.ctrlKey ? 0.009 : 0.0025)
      if (!pending)
        pending = requestAnimationFrame(() => {
          pending = 0
          const factor = Math.exp(Math.max(-1.4, Math.min(1.4, dx)))
          dx = 0
          set((o) => zoomAt(o, factor, x, y))
        })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', wheel)
      cancelAnimationFrame(pending)
    }
  }, [])
  function zoom(factor: number) {
    hover(undefined)
    set((o) => zoomAt(o, factor))
  }
  function point(e: React.PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    return [e.clientX - box.left, e.clientY - box.top]
  }
  const pos = position(t, locate(t, now, dow, tripDay))
  const [x, y] = project(v, pos)
  const ax = Math.round(x / 12) * 12,
    ay = Math.round(y / 12) * 12
  const names = useMemo(() => arrange(v, t, ax, ay), [v, t, ax, ay, loaded])
  const visible = useMemo(
    () => pickFleet(v, fleet, names, t, x, y, filter === 'solo'),
    [v, fleet, names, t, x, y, filter],
  )
  return (
    <>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        ref={ref}
        className="railMap"
        role="application"
        data-zoom={v.s.toFixed(2)}
        aria-label="India railway map. Use arrow keys to pan, plus and minus to zoom and Home for the whole network."
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.ctrlKey || e.metaKey) return
          if (e.key === '+' || e.key === '=') zoom(1.5)
          if (e.key === '-') zoom(1 / 1.5)
          if (e.key === 'Home') set(home)
          if (e.key.startsWith('Arrow')) {
            e.preventDefault()
            hover(undefined)
            set((o) =>
              pan(
                o,
                e.key === 'ArrowLeft' ? 65 : e.key === 'ArrowRight' ? -65 : 0,
                e.key === 'ArrowUp' ? 65 : e.key === 'ArrowDown' ? -65 : 0,
              ),
            )
          }
        }}
        onDoubleClick={(e) => {
          if (identify(e.target)) return
          const [x, y] = point(e)
          set((o) => zoomAt(o, 1.8, x, y))
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          toggle(false)
          hover(undefined)
          pressed.current = identify(e.target)
          e.currentTarget.setPointerCapture(e.pointerId)
          const all = pointers.current
          all.set(e.pointerId, point(e))
          moved.current = all.size === 1 ? 0 : 100
        }}
        onPointerMove={(e) => {
          const all = pointers.current,
            old = all.get(e.pointerId),
            p = point(e)
          if (!old) {
            if (e.pointerType === 'touch') return
            const tag = identify(e.target)
            hover(
              tag
                ? { ...tag, x: p[0], y: p[1], header: e.currentTarget.getBoundingClientRect().top }
                : undefined,
            )
            return
          }
          const dx = p[0] - old[0],
            dy = p[1] - old[1]
          moved.current += Math.abs(dx) + Math.abs(dy)
          if (all.size === 1) {
            if (moved.current >= 3) set((o) => pan(o, dx, dy))
          } else {
            const q = Array.from(all.values()).find((a) => a !== old)!
            const factor =
              Math.hypot(p[0] - q[0], p[1] - q[1]) / Math.max(1, Math.hypot(old[0] - q[0], old[1] - q[1]))
            set((o) => pan(zoomAt(o, factor, (q[0] + old[0]) / 2, (q[1] + old[1]) / 2), dx / 2, dy / 2))
          }
          all.set(e.pointerId, p)
        }}
        onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
        onPointerLeave={() => hover(undefined)}
        onPointerUp={(e) => {
          if (!pointers.current.delete(e.pointerId)) return
          const tag = pressed.current
          if (moved.current < 5 && tag) {
            if (wide) setWide(false)
            if (tag.train) select(service(tag.train))
            if (tag.station) station(tag.station)
            hover(undefined)
          }
        }}
      >
        <TrackLayer v={v} t={t} isolated={filter === 'solo'} />
        <StationLayer v={v} t={t} layout={names} />
        <VehicleLayer v={v} t={t} display={visible} x={x} y={y} />
      </svg>
      {tip && (
        <MapTip
          selectedDay={t.number === tip.train ? tripDay : undefined}
          tip={tip}
          v={v}
          now={now}
          dow={dow}
        />
      )}
      {scaleMark(v)}
      <div className="mapKeys">
        <div>
          <button
            title={wide ? 'Restore controls' : 'Expand map'}
            aria-label={wide ? 'Restore controls' : 'Expand map'}
            onClick={() => setWide(!wide)}
          >
            {wide ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
        <div>
          <button aria-label="Map layers" title="Map layers" onClick={() => toggle(!layers)}>
            <Layers />
          </button>
        </div>
        <div>
          <button aria-label="Zoom in" title="Zoom in" onClick={() => zoom(1.45)}>
            <Plus />
          </button>
          <button aria-label="Zoom out" title="Zoom out" onClick={() => zoom(1 / 1.45)}>
            <Minus />
          </button>
        </div>
        <div>
          <button
            aria-label="Fit selected route"
            title="Fit selected route"
            onClick={() => set(fit(t, home))}
          >
            <Route />
          </button>
          <button
            aria-label="Centre train"
            title="Centre train"
            onClick={() => set({ ...v, s: Math.max(265, v.s), lon: pos.lon, lat: pos.lat })}
          >
            <LocateFixed />
          </button>
          <button aria-label="All India" title="All India" onClick={() => set(home)}>
            <Scan />
          </button>
        </div>
      </div>
      {layers && (
        <div className="layers">
          {[
            ['all', 'All services'],
            ['fast', 'Premium trains'],
            ['solo', 'Selected route'],
          ].map(([k, label]) => (
            <button
              key={k}
              onClick={() => {
                setFilter(k)
                toggle(false)
              }}
            >
              {label}
              {filter === k && <Check size={16} />}
            </button>
          ))}
        </div>
      )}
    </>
  )
}
