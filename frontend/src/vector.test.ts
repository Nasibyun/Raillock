import { it, expect } from 'vitest'
import { project, level, position, railLines, routePath, type View } from './atlas'
import { zoomAt } from './MapView'
import { places, service, locate } from './network'
const v: View = { x: 980, y: 402, s: 23, w: 1600, h: 810, wide: false, lon: 82, lat: 21.35 }
it('keeps the requested station under the pointer across zoom levels and at the upper limit', () => {
  const [x, y] = project(v, places.PNP)
  let camera = v
  for (const factor of [2.3, 3.5, 2.7, 55, 0.5, 0.1]) {
    camera = zoomAt(camera, factor, x, y)
    const [px, py] = project(camera, places.PNP)
    expect(px).toBeCloseTo(x, 6)
    expect(py).toBeCloseTo(y, 6)
    expect(camera.s).toBeLessThanOrEqual(7000)
  }
})
it('loads detailed route geometry and renders track paths at three scales', () => {
  const t = service()
  const route = routePath(t)
  expect(route.startsWith('M')).toBe(true)
  expect(route.split(' ').length).toBeGreaterThan(500)
  for (const s of [23, 95, 950]) {
    const id = level({ ...v, s, lat: places.KOTA.lat, lon: places.KOTA.lon })
    const lines = railLines(id).join('')
    expect(lines.length).toBeGreaterThan(500)
    expect(lines).not.toMatch(/NaN|undefined|Infinity/)
  }
})
it('puts the highlighted train on its stop at departure, during a halt and at arrival', () => {
  const t = service()
  for (const [time, day, key] of [
    [t.start, 0, 'NDLS'],
    [1294, 0, 'KOTA'],
    [515, 1, 'MMCT'],
  ] as const) {
    const p = position(t, locate(t, time, 3 + day, day))
    expect(p.lon).toBeCloseTo(places[key].lon, 6)
    expect(p.lat).toBeCloseTo(places[key].lat, 6)
  }
})
