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
import { Architecture, Failure } from './Systems'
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
  architecture: <Architecture />,
  benchmarks: <Benchmarks />,
}
document.documentElement.dataset.theme = localStorage.theme || 'dark'
const client = new QueryClient()
function App() {
  const [page, set] = useState(location.hash.slice(2))
  useEffect(() => {
    function change() {
      set(location.hash.slice(2))
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  useStream()
  return (
    <MotionConfig reducedMotion="user">
      <Header page={page} />
      <main className={page === '' ? 'mapMain' : ''}>{routes[page] ?? <Home />}</main>
      {page !== '' && <Footer />}
    </MotionConfig>
  )
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
)
