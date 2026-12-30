import basemap from './coast.json?raw'
const coast = JSON.parse(basemap) as { land: number[][][]; lines: number[][][] }
import raw from './tracks.json?raw'
import { places, locate, nameOf, services, type ServiceInfo } from './network'

type Point = number[]

export type Geo = { lon: number; lat: number }
export type View = Geo & { s: number; x: number; y: number; w: number; h: number; wide: boolean }
type Tracks = {
  lines: string[]
  paths: Record<string, string>
  tiles: Record<string, string>
  levels: string[][][]
}
const tracks = JSON.parse(raw) as Tracks
const major: Record<string, string> = {
  NDLS: 'New Delhi',
  MMCT: 'Mumbai',
  HWH: 'Kolkata',
  MAS: 'Chennai',
  SBC: 'Bengaluru',
  SC: 'Hyderabad',
  ADI: 'Ahmedabad',
  JP: 'Jaipur',
  BPL: 'Bhopal',
  LKO: 'Lucknow',
  PNBE: 'Patna',
  NGP: 'Nagpur',
  GHY: 'Guwahati',
  BBS: 'Bhubaneswar',
  ERS: 'Kochi',
  VSKP: 'Visakhapatnam',
  ASR: 'Amritsar',
  MAO: 'Goa',
  PUNE: 'Pune',
  SINA: 'Srinagar',
  JU: 'Jodhpur',
  BSP: 'Bilaspur',
  TVC: 'Thiruvananthapuram',
  ST: 'Surat',
  BSB: 'Varanasi',
  MDU: 'Madurai',
  JBP: 'Jabalpur',
  RNC: 'Ranchi',
  BZA: 'Vijayawada',
  CDG: 'Chandigarh',
  BKN: 'Bikaner',
  DBRG: 'Dibrugarh',
  NJP: 'Siliguri',
  GWL: 'Gwalior',
  UDZ: 'Udaipur',
  JSM: 'Jaisalmer',
  RJT: 'Rajkot',
  INDB: 'Indore',
  JAT: 'Jammu',
  MAQ: 'Mangaluru',
  REWA: 'Rewa',
  AGC: 'Agra',
  KOTA: 'Kota',
  KKDE: 'Kurukshetra',
  PNP: 'Panipat',
}
export const priority = Object.keys(major)
export const mapName = (code: string) => major[code] || (code === 'SGO' ? 'Saugor' : nameOf(code))
export const project = (v: View, p: Geo) => [v.x + (p.lon - v.lon) * 0.93 * v.s, v.y + (v.lat - p.lat) * v.s]
export const worldTransform = (v: View) =>
  'translate(' +
  (v.x + (80 - v.lon) * v.s * 0.93) +
  ' ' +
  (v.y + (v.lat - 22) * v.s) +
  ') scale(' +
  v.s / 1e5 +
  ')'
const xy = (p: Point) => Math.round((p[0] - 80) * 93000) + ',' + Math.round((22 - p[1]) * 100000)
const path = (points: Point[]) => (points.length ? 'M' + points.map(xy).join(' ') : '')
export const land = coast.land.map((l) => path(l) + 'Z').join('')
export const regionLines = coast.lines.map(path).join('')
// The same signed polylines drive vehicle interpolation and the selected route.
function decode(text: string) {
  const values: number[] = []
  let value = 0,
    shift = 0
  for (let i = 0; i < text.length; i++) {
    const digit = text.charCodeAt(i) - 63
    value |= (digit & 31) << shift
    if (digit >= 32) shift += 5
    else {
      values.push(value & 1 ? -(value >>> 1) - 1 : value >>> 1)
      value = shift = 0
    }
  }
  return values
}
function indices(text: string) {
  let n = 0
  return decode(text).map((k) => (n += k))
}
function unpack(s: string) {
  const coords = decode(s),
    points: Point[] = []
  let x = 0,
    y = 0
  for (let i = 0; i < coords.length; i += 2) points.push([(x += coords[i]) / 1e5, (y += coords[i + 1]) / 1e5])
  return points
}
const decoded = new Map<number, Point[]>()
function line(id: number) {
  let points = decoded.get(id)
  if (!points) {
    points = unpack(tracks.lines[id - 1])
    decoded.set(id, points)
  }
  return points
}
const legs = new Map<string, { points: Point[]; lengths: Float64Array }>()
function leg(a: string, b: string) {
  const key = a + '-' + b
  let result = legs.get(key)
  if (!result) {
    const points: Point[] = []
    function append(p: Point) {
      const prev = points[points.length - 1]
      if (!prev || prev[0] !== p[0] || prev[1] !== p[1]) points.push(p)
    }
    append([places[a].lon, places[a].lat])
    if (tracks.paths[key])
      for (const id of indices(tracks.paths[key])) {
        const part = line(Math.abs(id))
        if (id > 0) part.forEach(append)
        else for (let j = part.length - 1; j >= 0; j--) append(part[j])
      }
    append([places[b].lon, places[b].lat])
    if (points.length === 1) points.push(points[0])
    const lengths = new Float64Array(points.length)
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1],
        q = points[i]
      lengths[i] = lengths[i - 1] + Math.hypot((q[0] - p[0]) * Math.cos((p[1] * Math.PI) / 180), q[1] - p[1])
    }
    result = { points, lengths }
    legs.set(key, result)
  }
  return result
}
export function position(t: ServiceInfo, z: ReturnType<typeof locate>) {
  const a = t.codes[z.next - 1],
    b = t.codes[z.next],
    rev = a > b
  const { points, lengths } = rev ? leg(b, a) : leg(a, b)
  const want = lengths[lengths.length - 1] * (rev ? 1 - z.ratio : z.ratio)
  let lo = 1,
    hi = points.length - 1
  while (lo < hi) {
    const m = (lo + hi) >>> 1
    if (lengths[m] < want) lo = m + 1
    else hi = m
  }
  const [x, y] = points[lo - 1],
    dx = points[lo][0] - x,
    dy = points[lo][1] - y
  const f = (want - lengths[lo - 1]) / (lengths[lo] - lengths[lo - 1] || 1)
  return {
    lon: x + f * dx,
    lat: y + f * dy,
    angle: (Math.atan2(-dy, dx * 0.93) * 180) / Math.PI + (rev ? 180 : 0),
  }
}
export function routePath(t: ServiceInfo) {
  let d = ''
  for (let i = 1; i < t.codes.length; i++) {
    const a = t.codes[i - 1],
      b = t.codes[i]
    const ps = a > b ? [...leg(b, a).points].reverse() : leg(a, b).points
    d += (i === 1 ? 'M' : 'L') + ps.map(xy).join(' ')
  }
  return d
}
const overviews = new Map<number, string[]>()
export function extent(v: View) {
  return {
    left: v.lon - v.x / (v.s * 0.93),
    right: v.lon + (v.w - v.x) / (v.s * 0.93),
    top: v.lat + v.y / v.s,
    bottom: v.lat - (v.h - v.y) / v.s,
  }
}
export function level(v: View) {
  if (v.s < 44) return 'overview'
  if (v.s < 215) return 'region'
  const e = extent(v)
  return [e.left, e.right, e.bottom, e.top].map(Math.floor).join(',')
}
export function railLines(id: string) {
  if (!id.includes(',')) {
    const n = id === 'overview' ? 0 : 1
    if (!overviews.has(n))
      overviews.set(
        n,
        tracks.levels[n].map((group) => group.map((p) => path(unpack(p))).join('')),
      )
    return overviews.get(n)!
  }
  const [l, r, b, u] = id.split(',').map(Number),
    seen = new Set<number>(),
    paths = ['', '']
  for (let x = l; x <= r; x++)
    for (let y = b; y <= u; y++) {
      const ids = tracks.tiles[x + ',' + y]
      if (ids)
        for (const k of indices(ids))
          if (!seen.has(k)) {
            seen.add(k)
            paths[+(k > 0)] += path(line(Math.abs(k)))
          }
    }
  return paths
}
export const premium = (t: ServiceInfo) => ['VNDB', 'RAJ', 'DRNT', 'SHT', 'TEJ', 'VNDS'].includes(t.kind)
export type Fleet = { t: ServiceInfo; p: ReturnType<typeof position> }[]
export function getFleet(now: number, dow: number, filter: string) {
  const fleet: Fleet = []
  for (const t of services) {
    if (filter === 'fast' && !premium(t)) continue
    const z = locate(t, now, dow)
    if (z.active) fleet.push({ t, p: position(t, z) })
  }
  return fleet
}
