import { applyTheme, savedMode } from './theme'
import { createRoot } from 'react-dom/client'
import { useState, useEffect } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'framer-motion'
import '@fontsource-variable/manrope/index.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './style.css'
import './radar.css'
import Radar from './Radar'
import Home from './Home'
import { Lab, Benchmarks } from './Lab'
import { Control } from './Control'
import { Seats } from './Inventory'
import { Failure } from './Systems'
import { Header, Footer } from './ui'
import { useStream } from './data'
const routes: Record<string, React.ReactNode> = {
  '': <Radar />,
  guide: <Home />,
  booking: <Seats key="book" />,
  control: <Control />,
  simulation: <Lab />,
  inventory: <Seats explore key="explore" />,
  failure: <Failure />,
  benchmarks: <Benchmarks />,
}
applyTheme(savedMode())
const client = new QueryClient()
function currentPage() {
  const slug = location.hash.slice(2)
  if (Object.hasOwn(routes, slug)) return slug
  history.replaceState(history.state, '', '#/')
  return ''
}
function App() {
  const [page, set] = useState(currentPage)
  useEffect(() => {
    function change() {
      set(currentPage())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  useStream()
  return (
    <MotionConfig reducedMotion="user">
      <Header page={page} />
      <main className={page === '' ? 'mapMain' : ''}>{routes[page]}</main>
      {page !== '' && <Footer />}
    </MotionConfig>
  )
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
)
