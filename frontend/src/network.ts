import raw from './network.json?raw'
type Station = { lon: number; lat: number; name: string; state: string }
export type ServiceInfo = {
  number: number
  no: string
  name: string
  kind: string
  mask: number
  codes: string[]
  arr: number[]
  offsets: number[]
  km: number[]
  start: number
  terms: string
}
type RecordRow = [string, string, string, number, string[], number[], number[]]
const source = JSON.parse(raw) as {
  stations: Record<string, [number, number, string, string]>
  services: RecordRow[]
}
export const places: Record<string, Station> = Object.fromEntries(
  Object.entries(source.stations).map(([k, [lon, lat, name, state]]) => [k, { lon, lat, name, state }]),
)
export const cities = Object.keys(places).sort((a, b) => places[a].name.localeCompare(places[b].name))
export const nameOf = (code: string) => places[code]?.name ?? code
const aliases: Record<string, string> = {
  NDLS: 'delhi ncr',
  CSMT: 'bombay',
  MMCT: 'bombay',
  SC: 'hyderabad',
  SBC: 'bangalore',
  HWH: 'kolkata calcutta',
  SDAH: 'kolkata',
  MAO: 'goa margao',
  MAS: 'madras',
  BSB: 'kashi banaras',
  PRYJ: 'allahabad',
  ERS: 'kochi cochin',
  AWB: 'aurangabad',
  MAQ: 'mangalore',
  VSKP: 'vizag',
  TVC: 'trivandrum',
  NJP: 'siliguri',
  GGN: 'gurgaon gurugram',
  PDY: 'pondicherry',
  MYS: 'mysore',
  BRC: 'baroda',
  SVDK: 'vaishno devi',
}
const terms = Object.fromEntries(
  cities.map((c) => [c, (c + ' ' + nameOf(c) + ' ' + (aliases[c] || '')).toLowerCase()]),
)
export const matches = (c: string, q: string) => terms[c].includes(q.toLowerCase().trim())
const labels: Record<string, string> = {
  '12952': 'Mumbai Tejas Rajdhani',
  '12951': 'New Delhi Tejas Rajdhani',
  '12013': 'Amritsar Shatabdi',
  '22436': 'Varanasi Vande Bharat',
  '12301': 'Howrah Rajdhani',
  '12045': 'Chandigarh Shatabdi',
  '12627': 'Karnataka Express',
  '12626': 'Kerala Express',
}
const title = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (m) => m.toUpperCase())
export const byStop = new Map<string, ServiceInfo[]>()
export const services: ServiceInfo[] = source.services.map(([no, s, kind, mask, codes, times, km], i) => {
  const start = times[1],
    name = labels[no] || title(s)
  const t = {
    number: 104 + i,
    no,
    name,
    kind,
    mask,
    codes,
    km,
    start,
    arr: codes.map((_, i) => times[2 * i] - start),
    offsets: codes.map((_, i) => times[2 * i + 1] - start),
    terms: (
      no +
      ' ' +
      name +
      ' ' +
      s +
      ' ' +
      kind +
      ' ' +
      codes.map((c) => terms[c]).join(' ')
    ).toLowerCase(),
  }
  for (const c of new Set(codes)) {
    if (!byStop.has(c)) byStop.set(c, [])
    byStop.get(c)!.push(t)
  }
  return t
})
export const search = (t: ServiceInfo, q: string) => t.terms.includes(q.toLowerCase().trim())
export const service = (n = 104) => services[n - 104] ?? services[0]
export const codeAt = (t: ServiceInfo, i: number) => t.codes.at(i)!
export const day = (mins: number) => ((mins % 1440) + 1440) % 1440
export const clock = (mins: number) =>
  [Math.floor(day(mins) / 60), Math.floor(day(mins) % 60)].map((n) => ('0' + n).slice(-2)).join(':')
export const plus = (mins: number) => (mins >= 1440 ? ' +' + Math.floor(mins / 1440) : '')
export const duration = (mins: number) =>
  [mins >= 60 ? Math.floor(mins / 60) + 'h' : '', mins % 60 ? Math.floor(mins % 60) + 'm' : '']
    .filter(Boolean)
    .join(' ') || '0m'
export const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10)
export const shift = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10)
export const weekday = (date: string) => new Date(date).getUTCDay()
export const operates = (t: ServiceInfo, d: number) => !!(t.mask & (1 << (((d % 7) + 7) % 7)))
export const runId = (date: string, n: number) =>
  100000000 + Math.round((Date.parse(date) - Date.UTC(2000, 0, 1)) / 86400000) * 20000 + n
export const dateOf = (id: number) => shift('2000-01-01', Math.floor((id - 100000000) / 20000))
export const runsFor = (t: ServiceInfo, date: string) =>
  Array.from({ length: 14 }, (_, i) => shift(date, i))
    .filter((d) => operates(t, weekday(d)))
    .map((d) => ({
      id: runId(d, t.number),
      date: d,
      number: t.number,
      departure: clock(t.start),
      name: t.name,
    }))
export function locate(t: ServiceInfo, now: number, d = weekday(today()), tripDay?: number) {
  let origin = now < t.start ? -1 : 0
  while (!operates(t, d + origin)) origin--
  if (tripDay !== undefined) origin = -tripDay
  const elapsed = now - origin * 1440 - t.start
  const arrived = tripDay !== undefined && elapsed >= t.arr.at(-1)!
  const active = elapsed >= 0 && elapsed < t.arr.at(-1)!
  let next = 1
  if (active) while (t.offsets[next] <= elapsed && next < t.codes.length - 1) next++
  if (arrived) next = t.codes.length - 1
  const a = next - 1,
    dwell = active && elapsed >= t.arr[next]
  const ratio = arrived
    ? 1
    : active
      ? Math.min(1, (elapsed - t.offsets[a]) / (t.arr[next] - t.offsets[a]))
      : 0
  const km = t.km[a] + ratio * (t.km[next] - t.km[a])
  if (!active && !arrived) {
    origin = now < t.start ? 0 : 1
    while (!operates(t, d + origin)) origin++
  }
  return {
    active,
    arrived,
    origin,
    elapsed,
    next,
    ratio,
    km,
    dwell,
    progress: km / t.km.at(-1)!,
    eta: Math.ceil(
      active ? (dwell ? t.offsets[next] : t.arr[next]) - elapsed : origin * 1440 + t.start - now,
    ),
  }
}
export type Leg = { t: ServiceInfo; a: number; b: number; start: number; end: number }
export function direct(from: string, to: string) {
  return (byStop.get(from) ?? [])
    .flatMap((t) => {
      const a = t.codes.indexOf(from),
        b = t.codes.indexOf(to, a + 1)
      return b > a ? [{ t, a, b, start: t.start + t.offsets[a], end: t.start + t.arr[b] }] : []
    })
    .sort((a, b) => a.start - b.start)
}
// Earliest arrival over repeated weekly departures, with 15 minutes for changes.
export function transfer(from: string, to: string, date = today()) {
  const dow = weekday(date),
    seen = new Set<string>(),
    best = new Map<string, number>([[from, 0]])
  type Label = { c: string; time: number; legs: Leg[] }
  const heap: Label[] = [{ c: from, time: 0, legs: [] }]
  function push(x: Label) {
    let i = heap.length
    while (i > 0 && heap[(i - 1) >> 1].time > x.time) {
      heap[i] = heap[(i - 1) >> 1]
      i = (i - 1) >> 1
    }
    heap[i] = x
  }
  while (heap.length) {
    const { c, time, legs } = heap[0],
      last = heap.pop()!
    if (heap.length) {
      let i = 0
      while (2 * i + 1 < heap.length) {
        let j = i * 2 + 1
        if (j + 1 < heap.length && heap[j + 1].time < heap[j].time) j++
        if (heap[j].time >= last.time) break
        heap[i] = heap[j]
        i = j
      }
      heap[i] = last
    }
    if (c === to) return legs
    if (seen.has(c)) continue
    seen.add(c)
    for (const t of byStop.get(c) ?? []) {
      const a = t.codes.indexOf(c)
      let d = Math.max(0, Math.ceil((time + (legs.length ? 15 : 0) - t.start - t.offsets[a]) / 1440))
      while (d < 14 && !operates(t, dow + d)) d++
      if (d >= 14) continue
      const base = t.start + d * 1440
      for (let b = a + 1; b < t.codes.length; b++) {
        const end = base + t.arr[b],
          dest = t.codes[b]
        if (end < (best.get(dest) ?? Infinity)) {
          best.set(dest, end)
          push({ c: dest, time: end, legs: [...legs, { t, a, b, start: base + t.offsets[a], end }] })
        }
      }
    }
  }
  return []
}
export function remember(run: number, a: number, b: number) {
  localStorage.rlRun = String(run)
  sessionStorage.rlSegment = JSON.stringify({ run, a, b })
}
export function remembered(run: number, last: number) {
  try {
    const v = JSON.parse(sessionStorage.rlSegment || 'null')
    if (v?.run === run && v.a >= 0 && v.a < v.b && v.b <= last) return { a: Number(v.a), b: Number(v.b) }
  } catch {}
  return { a: 0, b: last }
}
