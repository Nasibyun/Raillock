import { it, expect } from 'vitest'
import { overlaps, seatName, busy, type Result } from './data'
it('permits re-use at a shared station', () => {
  expect(overlaps({ a: 0, b: 3 }, 3, 6)).toBe(false)
  expect(overlaps({ a: 0, b: 3 }, 1, 4)).toBe(true)
})
it('labels seat numbers in their own coach', () => {
  expect(seatName(41)).toBe('C2 · 01')
  expect(seatName(24)).toBe('C1 · 24')
})
it('keeps polling a stop request until acknowledged', () => {
  expect(busy({ status: 'stopping' } as Result)).toBe(true)
  expect(busy({ status: 'stopped' } as Result)).toBe(false)
})
