export type Mode = 'auto' | 'light' | 'dark'

export function savedMode(): Mode {
  const mode = localStorage.getItem('railMode')
  return mode === 'dark' || mode === 'light' ? mode : 'auto'
}

export function resolveTheme(mode: Mode, now = Date.now()) {
  if (mode !== 'auto') return mode
  // India Standard Time is UTC+05:30 throughout the year.
  const hour = new Date(now + 330 * 60000).getUTCHours()
  return hour >= 6 && hour < 18 ? 'light' : 'dark'
}

export function applyTheme(mode: Mode) {
  const theme = resolveTheme(mode)
  const root = document.documentElement
  if (root.dataset.theme === theme) return
  root.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#111e25' : '#fffef6')
}
