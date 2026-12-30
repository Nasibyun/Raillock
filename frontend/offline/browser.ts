import reports from './reports.json'
const seats = Array.from({ length: 72 }, (_, i) => ({
  id: 1 + (i % 24) + 40 * Math.floor(i / 24),
  coach: 1 + Math.floor(i / 24),
  num: 1 + (i % 24),
  kind: ['Window', 'Aisle', 'Aisle', 'Window', 'Lower', 'Upper', 'Upper', 'Lower'][i % 8],
}))
import { service, today, runId } from './network'
const tickets: any[] = []
for (let n = 104; n <= 220; n++) {
  const last = service(n).codes.length - 1
  for (const id of [2, 5, 9, 12, 15, 18, 21, 24, 41, 47, 50, 82, 85, 91, 93, 98, 103, 46, 58, 61].slice(
    0,
    5 + ((n * 11) % 16),
  )) {
    const a = (id % 3) % last
    tickets.push({
      id: -id,
      run: runId(today(), n),
      seats: [id],
      ref: 'SAMPLE-' + id,
      a,
      b: Math.max(a + 1, last - (id % 3)),
      status: 'CONFIRMED',
    })
  }
}
const active = (t: any) => ['CONFIRMED', 'HELD', 'PAYMENT_PENDING'].includes(t.status)
function change(t: any, s: string) {
  t.status = s
  t.history.push({ state: s, at: new Date().toISOString() })
  if (s === 'HELD') t.end = Date.now() + 120000
}
function plan(t: any) {
  const available = seats.flatMap((s) => {
    const used = tickets.filter((x) => x.run === t.run && active(x) && x.seats.includes(s.id))
    if (used.some((x) => x.a < t.b && t.a < x.b)) return []
    const l = t.a - Math.max(0, ...used.filter((x) => x.b <= t.a).map((x) => x.b))
    const r =
      Math.min(service(t.run % 20000).codes.length - 1, ...used.filter((x) => x.a >= t.b).map((x) => x.a)) -
      t.b
    return [
      {
        ...s,
        score:
          (t.algo === 'first' ? 0 : t.algo === 'best' ? l + r : (l + r + t.b - t.a) ** 2 - l * l - r * r) +
          (t.pref !== 'Any' && t.pref !== s.kind ? 20 : 0),
      },
    ]
  })
  t.compatible = available.filter((s) => !t.seat || s.id === t.seat).length
  if (available.length < t.qty || !t.compatible) return []
  let best = Infinity,
    ids = []
  for (const a of available) {
    if (t.seat && a.id !== t.seat) continue
    const value = (s) => s.score + 3 * Math.abs(s.num - a.num) + (s.coach !== a.coach ? 100 : 0)
    const group = [
      a,
      ...available
        .filter((s) => s.id !== a.id)
        .sort((x, y) => value(x) - value(y))
        .slice(0, t.qty - 1),
    ]
    const cost = group.reduce((n, s) => n + value(s), 0)
    if (cost < best) {
      ids = group.map((s) => s.id)
      best = cost
    }
  }
  return ids
}
function refresh() {
  for (const t of tickets)
    if (['HELD', 'PAYMENT_PENDING'].includes(t.status)) {
      if (t.end <= Date.now()) change(t, 'EXPIRED')
      else if (t.status === 'PAYMENT_PENDING' && t.due <= Date.now()) change(t, 'CONFIRMED')
    }
  const positions = {}
  for (const t of tickets)
    if (t.status === 'WAITLISTED') {
      t.seats = plan(t)
      t.waitSeconds = Math.floor((Date.now() - t.created) / 1000)
      if (t.seats.length) {
        change(t, 'HELD')
        t.promoted = new Date().toISOString()
        delete t.position
      } else {
        positions[t.run] = (positions[t.run] || 0) + 1
        t.position = positions[t.run]
      }
    }
  for (const t of tickets)
    t.remaining = ['PAYMENT_PENDING', 'HELD'].includes(t.status)
      ? Math.max(0, Math.ceil((t.end - Date.now()) / 1000))
      : null
}
export function offline(path: string, b: any) {
  refresh()
  if (path === 'calendar') return { start: today() }
  if (path === 'simulations') return reports
  if (path.startsWith('simulations/')) return reports.find((r) => r.id === +path.split('/')[1])
  if (path === 'bookings') return tickets.filter((x) => x.id > 0).reverse()
  if (path.startsWith('runs/')) {
    const list = tickets.filter((x) => x.run === +path.split('/')[1])
    return {
      seats,
      allocations: list.flatMap((t) =>
        t.seats.map((seat) => ({ ...t, seat, state: t.status, active: active(t) })),
      ),
      queue: list.filter((x) => x.status === 'WAITLISTED'),
    }
  }
  if (path === 'holds') {
    const t = {
      ...b,
      id: tickets.length + 1,
      ref: 'DEMO-' + (tickets.length + 1),
      history: [],
      created: Date.now(),
      passenger: b.alias,
      reason: 'Waiting for compatible inventory',
    }
    t.seats = plan(t)
    change(t, t.seats.length ? 'HELD' : 'WAITLISTED')
    tickets.push(t)
    refresh()
    return t
  }
  const t = tickets.find((x) => x.id === (b?.booking ?? +path.split('/')[1]))
  if (!t) throw Error('Unknown preview booking')
  if (path.endsWith('/cancel')) change(t, t.status === 'CONFIRMED' ? 'REFUNDED' : 'CANCELLED')
  else if (t.status === 'HELD') {
    change(t, 'PAYMENT_PENDING')
    const delay = { delayed: 5000, timeout: 3000, late: 125000 }[b.mode]
    if (delay) t.due = Date.now() + delay
    else change(t, b.mode === 'fail' ? 'FAILED' : 'CONFIRMED')
  }
  refresh()
  return { ...t, uncertain: ['timeout', 'lost'].includes(b?.mode) }
}
