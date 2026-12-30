import { memo, useMemo } from 'react'
import {
  land,
  regionLines,
  project,
  worldTransform,
  mapName,
  priority,
  railLines,
  level,
  routePath,
  premium,
  type View,
  type Fleet,
} from './atlas'
import { byStop, places, type ServiceInfo } from './network'
const main = new Set(priority.slice(0, 16))
const hubs = Object.keys(places).sort((a, b) => (byStop.get(b)?.length || 0) - (byStop.get(a)?.length || 0))
type Rect = [number, number, number, number]
const collide = ([x, y, r, b]: Rect, [u, v, s, t]: Rect) => x < s && r > u && y < t && b > v
const west = new Set('MMCT CSMT ADI SBC MAO ASR SINA KOTA JP ERS BVI ST JAT PNP CDG JU BKN'.split(' '))
const measure = new Map<string, number>()
let testWidth: CanvasRenderingContext2D | null
function width(title: string, font: string) {
  const key = font + title
  if (measure.has(key)) return measure.get(key)!
  // This context only measures the bundled font. All visible layers are SVG.
  if (!testWidth) testWidth = document.createElement('canvas').getContext('2d')!
  testWidth.font = font
  const n = Math.ceil(testWidth.measureText(title).width)
  measure.set(key, n)
  return n
}
export function fontsReady() {
  measure.clear()
}
export function arrange(v: View, t: ServiceInfo, avoidX: number, avoidY: number) {
  const small = v.w < 741,
    local = v.s >= 175,
    city = v.s > 450
  const labels: {
    id: string
    name: string
    ax: number
    ay: number
    x: number
    y: number
    size: number
    weight: number
    selected: boolean
    strong: boolean
  }[] = []
  const labelAreas: Rect[] = []
  const occupied: Rect[] = [[avoidX - 25, avoidY - 25, avoidX + 25, avoidY + 25]]
  const spots: { c: string; x: number; y: number; selected: boolean }[] = []
  const inner = new Set(t.codes)
  const order = new Set([
    t.codes[0],
    t.codes.at(-1)!,
    ...main,
    ...t.codes,
    ...priority,
    ...(v.s > 41 ? hubs : []),
  ])
  // Reserve the station circles before placing text, including stops whose
  // names will not fit. This also keeps ordinary train icons clear of stops.
  const protect = (x: number, y: number, r: number): Rect => [x - r, y - r, x + r, y + r]
  for (const id of new Set([...inner, ...main])) {
    const [x, y] = project(v, places[id])
    if (x < 0 || y < 0 || x > v.w || y > v.h) continue
    const box = protect(x, y, inner.has(id) ? 6 : 5)
    occupied.push(box)
    labelAreas.push(box)
  }
  const toolbar = small ? 38 : 51
  if (!small || v.wide) occupied.push([0, v.h - 40, 138, v.h])
  occupied.push([v.w - 235, v.h - 22, v.w, v.h])

  const toolY = v.h * (v.wide ? 0.5 : small ? 0.4 : 0.46)
  const toolHalf = small ? 126 : 175
  occupied.push([v.w - toolbar - 18, toolY - toolHalf, v.w, toolY + toolHalf])
  if (!v.wide) {
    if (small) occupied.push([0, 0, v.w, 77], [0, v.h - 222, v.w, v.h])
    else
      occupied.push(
        [0, 0, v.w <= 1130 ? 330 : Math.min(352, v.w * 0.315) + 25, Math.min(v.h - 4, 650)],
        [v.w - 385, 0, v.w, 78],
        [v.x - 282, v.h - 97, v.x + 282, v.h],
      )
  }
  for (const id of order) {
    const [x, y] = project(v, places[id])
    if (x < 2 || x > v.w - 2 || y < 3 || y > v.h - 3) continue
    const selected = inner.has(id),
      big = main.has(id),
      important = selected || big
    const freq = byStop.get(id)?.length ?? 0
    if (!selected && local) spots.push({ c: id, x, y, selected })
    if (!selected && !big && !priority.includes(id) && !local && freq < (v.s < 70 ? 140 : 64)) continue
    if (!selected && small && !big && v.s < 18 && !['SINA', 'MAO', 'ASR'].includes(id)) continue
    if (!important && v.s < 20 && !small && freq < 50) continue
    const marker = protect(x, y, 5)
    if (!important && labelAreas.some((o) => collide(o, marker))) continue
    const name = mapName(id),
      size = (important ? 14 : city ? 13.5 : local || v.s > 60 ? 13 : 12) - (small ? 1 : 0),
      weight = selected ? 810 : big ? 790 : 660
    const w = width(name, weight + ' ' + size + 'px "Manrope Variable",sans-serif')
    const gap = selected ? 11 : 9
    const down = [x - w / 2, y + gap + size / 2 + 1],
      up = [x - w / 2, y - gap - size / 2 - 1]
    const opts = [
      [x + gap, y],
      [x - gap - w, y],
    ]
    if (west.has(id)) opts.reverse()
    opts.push(up, down)
    if (important) opts.push([x + gap, y - 12], [x - gap - w, y + 12])
    const padding = important ? 6 : city ? 9 : local ? 15 : 13
    for (const [left, cy] of opts) {
      const ax = Math.round(left),
        ay = Math.round(cy)
      const area: Rect = [ax - 2, ay - size * 0.6, ax + w + 2, ay + size * 0.65]
      if (
        ax < 6 ||
        ax + w >= v.w - 6 ||
        ay < size ||
        ay >= v.h - size ||
        occupied.some((o) => collide(o, area))
      )
        continue
      labels.push({ id, name, x, y, ax, ay, size, weight, selected, strong: important })
      if (!important) {
        occupied.push(marker)
        labelAreas.push(marker)
      }
      labelAreas.push([area[0] - 2, area[1] - 2, area[2] + 2, area[3] + 2])
      occupied.push([
        area[0] - padding,
        area[1] - padding * 0.54,
        area[2] + padding,
        area[3] + padding * 0.54,
      ])
      break
    }
  }
  return { labels, spots, labelAreas }
}
const seas: [string, number, number][] = [
  ['Arabian Sea', 67.8, 14.1],
  ['Bay of Bengal', 88.1, 14.4],
  ['Indian Ocean', 79.8, 3.5],
]
const terrain: [string, number, number][] = [
  ['Nepal', 84.5, 28.45],
  ['Bhutan', 90.6, 27.55],
  ['Sri Lanka', 80.6, 7],
  ['Myanmar', 96.7, 21.8],
  ['Himalayas', 83, 31.25],
]
export const TrackLayer = memo(function TrackLayer({
  v,
  t,
  isolated,
}: {
  v: View
  t: ServiceInfo
  isolated: boolean
}) {
  const zoom = level(v)
  const [branch, main] = useMemo(() => railLines(zoom), [zoom])
  const selected = useMemo(() => routePath(t), [t])
  const [x, y] = project(v, { lon: 80, lat: 22 })
  const fine = v.s > 215,
    local = v.s > 500
  const spacing = v.s > 500 ? 0.1 : v.s > 170 ? 0.5 : v.s > 65 ? 1 : 2.5
  const mesh = spacing * v.s
  const move = worldTransform(v)
  return (
    <g className="geography" pointerEvents="none">
      <defs>
        <pattern id="graticule" width={mesh * 0.93} height={mesh} x={x} y={y} patternUnits="userSpaceOnUse">
          <path
            d={'M0 ' + mesh + 'V0H' + mesh * 0.93}
            stroke="var(--atlas-grid)"
            strokeWidth="1"
            fill="none"
          />
        </pattern>
      </defs>
      <g transform={move} strokeLinejoin="round">
        <path
          d={land}
          fill="var(--atlas-land)"
          vectorEffect="non-scaling-stroke"
          stroke="var(--shore)"
          strokeWidth={1.2}
        />
        <path
          d={regionLines}
          fill="none"
          vectorEffect="non-scaling-stroke"
          stroke="var(--border-map)"
          strokeWidth={0.87}
        />
      </g>
      <rect width="100%" height="100%" fill="url(#graticule)" />
      {seas.map(([name, lon, lat]) => {
        const [x, y] = project(v, { lon, lat })
        return (
          <text x={x} y={y} textAnchor="middle" className="sea" key={name}>
            {name}
          </text>
        )
      })}
      {v.s > 16 &&
        terrain.map(([name, lon, lat]) => {
          const [x, y] = project(v, { lon, lat })
          return (
            <text x={x} y={y} textAnchor="middle" className="terrain" key={name}>
              {name.toUpperCase()}
            </text>
          )
        })}
      <g transform={move} fill="none" strokeLinejoin="round" strokeLinecap="round">
        <g opacity={isolated ? 0.18 : 1}>
          {[branch, main].map((d, i) => (
            <g key={i}>
              {fine && (
                <path
                  d={d}
                  stroke="var(--atlas-shadow)"
                  vectorEffect="non-scaling-stroke"
                  strokeWidth={(local ? 5.5 : 4) + i}
                />
              )}
              <path
                d={d}
                stroke={i ? 'var(--trunk)' : 'var(--branch)'}
                vectorEffect="non-scaling-stroke"
                strokeWidth={(local ? 3.5 : fine ? 2 : v.s < 40 ? 0.85 : 1.2) + i * 0.45}
              />
              {local && (
                <path
                  d={d}
                  stroke="var(--atlas-land)"
                  vectorEffect="non-scaling-stroke"
                  strokeDasharray="5 3"
                  strokeLinecap="butt"
                  strokeWidth={1.5}
                />
              )}
            </g>
          ))}
        </g>
        <path
          d={selected}
          vectorEffect="non-scaling-stroke"
          stroke="var(--route)"
          strokeOpacity=".13"
          strokeWidth={local ? 16 : 11}
        />
        <path
          d={selected}
          vectorEffect="non-scaling-stroke"
          stroke="var(--atlas-shadow)"
          strokeWidth={local ? 8 : 5.5}
        />
        <path
          d={selected}
          vectorEffect="non-scaling-stroke"
          stroke="var(--route)"
          strokeWidth={local ? 5 : 3.25}
        />
        {local && (
          <path
            d={selected}
            vectorEffect="non-scaling-stroke"
            stroke="var(--atlas-shadow)"
            strokeDasharray="6 3"
            strokeLinecap="butt"
            strokeWidth="1.8"
          />
        )}
      </g>
    </g>
  )
})
type Layout = ReturnType<typeof arrange>
export const StationLayer = memo(function StationLayer({
  v,
  t,
  layout,
}: {
  v: View
  t: ServiceInfo
  layout: Layout
}) {
  const marked = new Set(layout.labels.map((k) => k.id))
  return (
    <g className="stations">
      {layout.spots.map(
        ({ c, x, y }) =>
          !marked.has(c) && (
            <circle
              key={c}
              data-station={c}
              cx={x}
              cy={y}
              r={v.s > 500 ? 2.9 : 1.9}
              stroke="var(--atlas-land)"
              strokeWidth={1.2}
              fill="var(--quiet-dot)"
            />
          ),
      )}
      {Array.from(new Set(t.codes)).map((c) => {
        const [x, y] = project(v, places[c])
        if (x < 0 || x > v.w || y < 0 || y > v.h) return null
        const terminal = c === t.codes[0] || c === t.codes.at(-1)
        return (
          <g key={c} transform={'translate(' + x + ' ' + y + ')'} data-station={c}>
            <circle
              r={terminal ? 6 : 4.3}
              fill="var(--atlas-shadow)"
              stroke="var(--route)"
              strokeWidth={terminal ? 2.5 : 1.8}
            />
            <circle r={terminal ? 2.6 : 1.65} fill="var(--route)" />
          </g>
        )
      })}
      {layout.labels.map((o) => (
        <g key={'station-' + o.id} data-station={o.id}>
          {!o.selected && (
            <circle
              cx={o.x}
              cy={o.y}
              r={o.strong ? 3.65 : 2.65}
              fill={o.strong ? 'var(--map-ink)' : 'var(--quiet-dot)'}
              stroke="var(--atlas-shadow)"
              strokeWidth="1.55"
            />
          )}
          <text
            className={'placeName ' + (o.selected ? 'chosenPlace' : o.strong ? 'cityName' : '')}
            x={o.ax}
            y={o.ay + o.size * 0.35}
            fontSize={o.size}
            fontWeight={o.weight}
          >
            {o.name}
          </text>
        </g>
      ))}
    </g>
  )
})
export function pickFleet(
  v: View,
  fleet: Fleet,
  layout: Layout,
  t: ServiceInfo,
  x: number,
  y: number,
  solo: boolean,
) {
  const display: { other: ServiceInfo; x: number; y: number; angle: number }[] = []
  if (solo) return display
  const scale = v.s > 220 ? 1.28 : v.s > 75 ? 1.09 : v.w < 741 ? 0.87 : 1
  const step = v.w < 741 ? 29 : v.s > 160 ? 35 : 32
  const taken = new Set<number>()
  for (const { t: other, p } of fleet) {
    const [a, b] = project(v, p)
    if (a < 8 || a > v.w - 8 || b < 8 || b > v.h - 8 || t === other || Math.hypot(a - x, b - y) < 35) continue
    const cell = Math.floor(a / step) * 10000 + Math.floor(b / step)
    if (
      taken.has(cell) ||
      display.some((h) => Math.abs(h.x - a) < 21 * scale && Math.abs(h.y - b) < 21 * scale)
    )
      continue
    const r = 10 * scale,
      box: Rect = [a - r, b - r, a + r, b + r]
    if (layout.labelAreas.some((o) => collide(box, o))) continue
    taken.add(cell)
    display.push({ other, x: a, y: b, angle: p.angle })
  }
  return display
}
export function VehicleLayer({
  v,
  display,
  x,
  y,
  t,
}: {
  v: View
  display: ReturnType<typeof pickFleet>
  x: number
  y: number
  t: ServiceInfo
}) {
  const scale = v.s > 220 ? 1.28 : v.s > 75 ? 1.09 : v.w < 741 ? 0.87 : 1
  return (
    <g className="vehicles">
      <defs>
        <g id="carGlyph">
          <path
            d="M-7.25 -4.25H2.8Q6 -4.25 8.05 -1.3Q8.9 0 8.05 1.3Q6 4.25 2.8 4.25H-7.25Q-9 4.25 -9 2.5V-2.5Q-9 -4.25 -7.25 -4.25Z"
            fill="currentColor"
            stroke="var(--train-outline)"
            strokeWidth="1.55"
          />
          <path
            d="M1.95-2.67 H3Q5.3-2.5 6.15 0Q5.3 2.5 3 2.67H1.95Q3.15 0 1.95-2.67"
            fill="var(--train-window)"
          />
          <path
            d="M-5.5-2.1V2.1M-2.95-2.1V2.1"
            fill="none"
            stroke="var(--train-window)"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
        </g>
      </defs>
      {display.map(({ other, x, y, angle }) => (
        <g
          className={premium(other) ? 'rapid' : 'localTrain'}
          key={other.number}
          data-train={other.number}
          transform={'translate(' + x + ' ' + y + ') rotate(' + angle + ') scale(' + scale + ')'}
        >
          <circle r="11" fill="transparent" />
          <use href="#carGlyph" pointerEvents="none" />
        </g>
      ))}
      <g transform={'translate(' + x + ' ' + y + ')'} className="selectedVehicle" data-train={t.number}>
        <circle
          r="29"
          fill="var(--route)"
          opacity=".10"
          stroke="var(--route)"
          strokeWidth="1.4"
          pointerEvents="none"
        />
        <circle
          r="21"
          fill="var(--route)"
          opacity=".22"
          stroke="var(--route)"
          strokeWidth="1.4"
          pointerEvents="none"
        />
        <circle r="15.7" stroke="#fffef6" strokeWidth="2" fill="var(--selected-fill)" />
        <g stroke="#fffef6" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <rect x="-6.3" y="-8.4" width="12.6" height="14.1" rx="3" />
          <path d="M-3.7 5.9L-6.7 9M3.7 5.9L6.7 9M-5 8H5" />
          <rect x="-4.1" y="-5.9" width="8.2" height="5.6" rx="1.5" fill="#fffef6" stroke="none" />
          <path d="M-3 2.4h.15M3 2.4h.15" strokeWidth="2.1" />
        </g>
      </g>
    </g>
  )
}
