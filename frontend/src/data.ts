import { service, runsFor, remember, today, shift } from './network'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, useEffect } from 'react'
export const stops = ['New Delhi', 'Panipat', 'Kurukshetra', 'Ambala', 'Ludhiana', 'Jalandhar', 'Amritsar']
export const codes = ['NDLS', 'PNP', 'KKDE', 'UMB', 'LDH', 'JUC', 'ASR']
export const algos = { first: 'First fit', best: 'Best fit', fragment: 'Fragmentation-aware' }
export const locks = {
  exclusion: 'GiST exclusion',
  pessimistic: 'Pessimistic lock',
  optimistic: 'Optimistic revision',
}
export type Train = { id: number; date: string; name: string; number: number; departure: string }
export type Seat = { id: number; coach: number; num: number; kind: string }
export type Span = { a: number; b: number }
export type Allocation = Span & {
  seat: number
  state: string
  active: boolean
  remaining: number | null
  ref: string
}
export type Event = Span & { id: number; ref: string; status: string; at: string }
export type Inventory = {
  seats: Seat[]
  allocations: Allocation[]
  queue: (Span & { qty: number; seat: number })[]
  events: Event[]
  checks: Record<string, number>
  connections: number
  http: Record<string, number>
}
export type Ticket = Span & {
  id: number
  ref: string
  status: string
  qty: number
  run: number
  seats: number[]
  passenger: string
  remaining: number | null
  promoted?: string
  reason?: string
  compatible: number
  waitSeconds: number
  position?: number
  history: { at: string; state: string }[]
}
export type Config = {
  scenario: string
  attempts: number
  seats: number
  coaches: number
  trains: number
  workers: number
  ttl: number
  rate: number
  seed: number
  success: number
  cancel: number
  distribution: string
  algo: string
  lock: string
}
export type Sample = { request: number; state: string; ms: number; id: number; at: number }
export type Result = {
  id: number
  config: Config
  status: string
  created: string
  report: Record<string, any> & {
    timeline?: Sample[]
    series?: { t: number; completed: number; accepted: number }[]
  }
}
export const overlaps = (x: Span, a: number, b: number) => x.a < b && a < x.b
export const seatName = (id: number) =>
  'C' + (1 + Math.floor((id - 1) / 40)) + ' · ' + String(1 + ((id - 1) % 40)).padStart(2, '0')
export const fmt = (x?: number | null, d = 0) =>
  x == null ? '—' : x.toLocaleString('en-US', { maximumFractionDigits: d })
export const sum = (obj: Record<string, number>) => Object.values(obj).reduce((a, b) => a + b, 0)
let opening: Promise<string> | undefined
async function token() {
  if (localStorage.rlSession) return localStorage.rlSession as string
  return (opening ??= fetch('/api/v1/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
    .then(async (r) => {
      if (!r.ok) throw Error('Session unavailable')
      return (localStorage.rlSession = (await r.json()).token as string)
    })
    .finally(() => (opening = undefined)))
}
export async function api<T>(path: string, body?: unknown, key = crypto.randomUUID()): Promise<T> {
  const auth = path === 'readiness' ? '' : await token()
  const res = await fetch('/api/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: 'Bearer ' + auth,
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
      ...(sessionStorage.operator ? { 'X-Operator': sessionStorage.operator } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  })
  if (res.status === 401) delete localStorage.rlSession
  const data = await res.json().catch(() => {
    throw Error('RailLock API offline')
  })
  if (!res.ok) throw Error(data.error || 'Request failed')
  return data
}
export function useData<T>(path: string, interval: number | false = false) {
  return useQuery({
    queryKey: [path],
    queryFn: () => api<T>(path),
    enabled: !!path,
    refetchInterval: interval,
    retry: 1,
  })
}
export function useHealth() {
  return useData<{ ready: boolean; admin: boolean; local: boolean }>('readiness', 8000)
}
export function useStream() {
  const client = useQueryClient()
  useEffect(() => {
    let stopped = false,
      timer: number
    function connect() {
      const ws = new WebSocket(
        (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/v1/updates',
      )
      ws.onmessage = () =>
        client.invalidateQueries({ predicate: (q) => /^(runs|bookings)/.test(String(q.queryKey[0])) })
      ws.onclose = () => {
        if (!stopped)
          timer = window.setTimeout(() => {
            close = connect()
          }, 3500)
      }
      return () => ws.close()
    }
    let close = connect()
    return () => {
      stopped = true
      clearTimeout(timer)
      close()
    }
  }, [client])
}
export function useRun() {
  const calendar = useData<{ start: string }>('calendar', 60000)
  const [run, setRun] = useState(Number(localStorage.rlRun) || 0)
  const info = service(run % 20000)
  const trains = runsFor(info, calendar.data?.start || today())
  const active = trains.find((t) => t.id === run) ?? trains[0]
  const inv = useData<Inventory>(calendar.data ? 'runs/' + active.id + '/inventory' : '', 3500)
  return {
    trains,
    active,
    info,
    inv,
    base: calendar.data?.start || today(),
    choose: (id: number, a = 0, b = service(id % 20000).codes.length - 1) => {
      remember(id, a, b)
      setRun(id)
    },
    error: calendar.error || inv.error,
  }
}
export const busy = (r?: Result) => !!r && ['queued', 'running', 'stopping'].includes(r.status)
