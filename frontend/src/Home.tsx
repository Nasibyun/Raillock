import { useState } from 'react'
import {
  ArrowRight,
  Play,
  Pause,
  Network,
  Armchair,
  ChevronRight,
  MoveRight,
  CircleCheck,
  CircleAlert,
  TrainFront,
} from 'lucide-react'
import { Express } from './Express'
import { stops, codes } from './data'
import { Race } from './Lab'
import { Link } from './ui'
export function RouteDemo() {
  const [split, setSplit] = useState(3),
    [conflict, setConflict] = useState(false),
    [playing, play] = useState(true)
  return (
    <section className="panel demo">
      <div className="row">
        <div className="flex items-center gap-3">
          <span className="tile">
            <Armchair size={21} />
          </span>
          <div>
            <h2>One seat, two journeys</h2>
            <div className="sub">Select a transfer station to divide the route.</div>
          </div>
        </div>
        <div className="flex gap-3 items-center">
          <span className="chip">COACH C1 &nbsp; / &nbsp; SEAT 21</span>
          <button
            className="icon"
            aria-label={playing ? 'Pause train' : 'Play train'}
            onClick={() => play(!playing)}
          >
            {playing ? <Pause size={15} /> : <Play size={15} />}
          </button>
        </div>
      </div>
      <div className="trackWrap">
        <div className="track">
          <div className="trackLine">
            <div style={{ width: (split / 6) * 100 + '%' }} />
          </div>
          <div className="mini" style={{ animationPlayState: playing ? 'running' : 'paused' }}>
            <TrainFront size={18} />
          </div>
          {stops.map((s, i) => (
            <button
              key={s}
              disabled={!i || i === 6}
              aria-pressed={i === split}
              className={i < split ? 'blue' : i === split ? 'junction' : 'green'}
              style={{ left: (i * 100) / 6 + '%' }}
              onClick={() => setSplit(i)}
            >
              <i />
              <b>{s}</b>
              <small>{codes[i]}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="journeys">
        <span>
          <i />
          New Delhi <MoveRight />
          {stops[split]}
        </span>
        <span>
          <i />
          {stops[split]} <MoveRight /> Amritsar
        </span>
        <button className={conflict ? 'danger' : 'ok'} onClick={() => setConflict(!conflict)}>
          {conflict ? <CircleAlert /> : <CircleCheck />}
          {conflict ? 'Overlap detected' : 'No overlap'}
          <ChevronRight />
        </button>
      </div>
      {conflict && (
        <p className="warn">
          A third passenger from Panipat to Ludhiana would occupy three segments that are already sold. The
          engine rejects the request for seat 21. <button onClick={() => setConflict(false)}>Clear</button>
        </p>
      )}
    </section>
  )
}
export default function Home() {
  return (
    <>
      <section className="hero">
        <div className="wrap">
          <div className="copy">
            <div className="kicker">Railway reservation engine</div>
            <h1>
              One seat.
              <br />
              Multiple journeys.
              <br />
              <span>Zero conflicts.</span>
            </h1>
            <p>
              Explore how RailLock allocates seats across route segments and prevents double bookings under
              concurrent demand.
            </p>
            <div className="actions">
              <a className="primary" href="#/simulation">
                <Play size={16} fill="currentColor" />
                Launch simulator
              </a>
              <a className="secondary" href="#/architecture">
                <Network size={18} />
                Explore architecture
              </a>
            </div>
          </div>
          <Express />
        </div>
      </section>
      <div className="wrap">
        <RouteDemo />
        <Race />
        <section className="row links">
          <div>
            <h2>Trace a reservation</h2>
            <p>Hold a seat, simulate payment and inspect the committed segments.</p>
          </div>
          <div className="actions">
            <Link to="inventory">View inventory</Link>
            <a className="secondary" href="#/booking">
              Book a seat <ArrowRight size={17} />
            </a>
          </div>
        </section>
      </div>
    </>
  )
}
