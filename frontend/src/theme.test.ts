import { expect, it } from 'vitest'
import { resolveTheme } from './theme'

it('uses the actual IST clock for Auto and respects overrides', () => {
  const at = (time: string) => Date.parse('2026-12-31T' + time + '+05:30')
  expect(resolveTheme('auto', at('05:59:59'))).toBe('dark')
  expect(resolveTheme('auto', at('06:00:00'))).toBe('light')
  expect(resolveTheme('auto', at('17:59:59'))).toBe('light')
  expect(resolveTheme('auto', at('18:00:00'))).toBe('dark')
  expect(resolveTheme('light', at('23:00:00'))).toBe('light')
  expect(resolveTheme('dark', at('12:00:00'))).toBe('dark')
})
