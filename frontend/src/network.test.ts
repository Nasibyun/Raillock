import { it, expect } from 'vitest'
import {
  services,
  places,
  transfer,
  locate,
  runsFor,
  dateOf,
  service,
  direct,
  operates,
  weekday,
} from './network'
it('imports the whole pinned network with strictly increasing calls and aligned lengths', () => {
  expect(Object.keys(places)).toHaveLength(8411)
  expect(new Set(services.map((t) => t.no)).size).toBe(12352)
  expect(
    services.every(
      (t) =>
        t.km.length === t.codes.length &&
        t.codes.every((c, i) => places[c] && t.arr[i] <= t.offsets[i] && (!i || t.arr[i] > t.offsets[i - 1])),
    ),
  ).toBe(true)
})
it('places a train at its stop during dwell and handles next-day arrivals', () => {
  const t = service(104)
  expect(t.no).toBe('12952')
  expect(locate(t, 1294, 3, 0).dwell).toBe(true)
  expect(locate(t, 514, 4, 1).active).toBe(true)
  expect(locate(t, 515, 4, 1).arrived).toBe(true)
  expect(locate(t, 515, 4, 0).active).toBe(false)
})
it('preserves masked origin dates and service identifiers through booking', () => {
  const valid = services.every((t) => {
    const list = runsFor(t, '2026-12-30')
    return (
      list.length >= 2 &&
      list.every((r) => r.id % 20000 === t.number && dateOf(r.id) === r.date && operates(t, weekday(r.date)))
    )
  })
  expect(valid).toBe(true)
}, 20000)
it('plans a direct leg and a schedule-compatible interchange', () => {
  expect(direct('PNP', 'KKDE').length).toBeGreaterThan(0)
  const legs = transfer('KKDE', 'RMM', '2026-12-30')
  expect(legs.length).toBeGreaterThan(1)
  expect(legs[0].t.codes[legs[0].a]).toBe('KKDE')
  expect(legs.at(-1)!.t.codes[legs.at(-1)!.b]).toBe('RMM')
  expect(legs.every((x, i) => !i || x.start - legs[i - 1].end >= 15)).toBe(true)
}, 20000)
