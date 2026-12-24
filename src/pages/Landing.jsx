import { useEffect, useRef, useState } from 'react'
import { Activity, Camera, Lock, Sparkles } from 'lucide-react'
import Login from './Login'
import { startDemo } from '../lib/demo'
import { OPEN_SIGNUP_KEY } from '../components/DemoBanner'
import { useCountUp } from '../lib/useCountUp'

const FEATURES = [
  {
    icon: Sparkles,
    color: 'var(--accent)',
    title: 'See what’s left, at a glance',
    text: 'One number that matters — what you can still spend this month — with a ring that fills as the month goes.',
  },
  {
    icon: Camera,
    color: 'var(--purple)',
    title: 'Log spending in seconds',
    text: 'Type it, snap a receipt and let Earmark read it, or sync the Google Sheet you already keep.',
  },
  {
    icon: Activity,
    color: 'var(--green)',
    title: 'Habits and goals that stick',
    text: 'Track the gym, reading or anything else, and watch savings goals and badges grow.',
  },
  {
    icon: Lock,
    color: 'var(--amber)',
    title: 'Private by design',
    text: 'Only you can see your numbers. Not other users, and not even the people who run Earmark.',
  },
]

const PREVIEW_ROWS = [
  { name: 'Groceries', pct: 60, color: '#ff8c5a' },
  { name: 'Transport', pct: 63, color: '#38bdf8' },
  { name: 'Dining & misc', pct: 41, color: '#ffb347' },
  { name: 'Emergency fund', pct: 100, color: '#10b981' },
]

const PREVIEW_TOASTS = [
  '✓ Added Market run · UGX 96,000',
  '🎯 Emergency fund is full!',
  '🔥 5-day no-spend streak',
  '✓ Added Boda to work · UGX 7,000',
]

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Cycles the little toast under the preview, as if things are being logged. */
function usePreviewToast() {
  const [index, setIndex] = useState(0)
  useEffect(() => {
    if (reducedMotion()) return undefined
    const id = setInterval(() => setIndex((i) => (i + 1) % PREVIEW_TOASTS.length), 3400)
    return () => clearInterval(id)
  }, [])
  return index
}

/** Adds .is-visible to the element once it scrolls into view. */
function useReveal() {
  const ref = useRef(null)
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true)
          io.disconnect()
        }
      },
      { threshold: 0.15 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return [ref, visible]
}

/** A small picture of the dashboard so visitors can see what they'll get. */
function AppPreview() {
  const r = 30
  const c = 2 * Math.PI * r
  const amount = useCountUp(1222000, 1400)
  const pct = useCountUp(65, 1200)
  const toast = usePreviewToast()
  return (
    <div className="landing-preview-float">
    <div className="landing-preview" aria-hidden>
      <div className="landing-preview-top">
        <div>
          <div className="landing-preview-label">Left to spend</div>
          <div className="landing-preview-amount">UGX {amount.toLocaleString('en-US')}</div>
          <div className="landing-preview-mood">🎉 Ahead of pace this month</div>
        </div>
        <svg viewBox="0 0 80 80" width="76" height="76" className="landing-preview-ring">
          <circle cx="40" cy="40" r={r} fill="none" stroke="var(--border2)" strokeWidth="8" />
          <circle
            cx="40"
            cy="40"
            r={r}
            fill="none"
            stroke="var(--green)"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * 0.35}
            transform="rotate(-90 40 40)"
          />
          <text x="40" y="45" textAnchor="middle" fontSize="15" fontWeight="800" fill="var(--text)">
            {pct}%
          </text>
        </svg>
      </div>
      <div className="landing-preview-rows">
        {PREVIEW_ROWS.map((row, i) => (
          <div key={row.name} className="landing-preview-row">
            <span>{row.name}</span>
            <div className="landing-preview-bar">
              <i style={{ width: `${row.pct}%`, background: row.color, animationDelay: `${0.3 + i * 0.12}s` }} />
            </div>
          </div>
        ))}
      </div>
      <div key={toast} className={`landing-preview-toast${toast ? ' is-next' : ''}`}>
        {PREVIEW_TOASTS[toast]}
      </div>
    </div>
    </div>
  )
}

function readOpenSignup() {
  try {
    const want = sessionStorage.getItem(OPEN_SIGNUP_KEY)
    sessionStorage.removeItem(OPEN_SIGNUP_KEY)
    return Boolean(want)
  } catch {
    return false
  }
}

export default function Landing() {
  // Coming from the demo's "Create my own account": open on sign up.
  const [authMode, setAuthMode] = useState(() => (readOpenSignup() ? 'signup' : 'signin'))
  const panelRef = useRef(null)
  const [demoBusy, setDemoBusy] = useState(false)
  const [demoError, setDemoError] = useState('')
  const [featuresRef, featuresVisible] = useReveal()

  const tryDemo = async () => {
    setDemoBusy(true)
    setDemoError('')
    try {
      await startDemo()
    } catch (err) {
      setDemoError(err.message || 'Could not start the demo')
      setDemoBusy(false)
    }
  }

  const openAuth = (mode) => {
    setAuthMode(mode)
    panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <div className="landing">
      <header className="landing-nav">
        <div className="landing-brand">
          <span className="landing-brand-icon" aria-hidden>💰</span> Earmark
        </div>
        <button type="button" className="landing-nav-link" onClick={() => openAuth('signin')}>
          Sign in
        </button>
      </header>

      <main className="landing-main">
        <section className="landing-hero">
          <div className="landing-copy">
            <p className="landing-kicker">Your money, made calm</p>
            <h1 className="landing-title">
              Know where every <span className="landing-highlight">shilling</span> goes.
            </h1>
            <p className="landing-lead">
              Earmark is a friendly budget for everyday life. Log spending in seconds, see what’s left at a glance,
              and build habits that make next month easier.
            </p>
            <div className="landing-ctas">
              <button type="button" className="landing-cta" onClick={() => openAuth('signup')}>
                Get started — it’s free
              </button>
              <button type="button" className="landing-cta-ghost" onClick={() => openAuth('signin')}>
                I already have an account
              </button>
            </div>
            <button type="button" className="landing-demo" onClick={tryDemo} disabled={demoBusy}>
              {demoBusy ? 'Setting up the demo…' : '👀 Just looking? Try it with sample data'}
            </button>
            {demoError && <p className="landing-demo-error">{demoError}</p>}
            <AppPreview />
          </div>

          <div className="landing-auth" ref={panelRef}>
            {/* key resets the form when a CTA switches between sign in and sign up */}
            <Login key={authMode} embedded initialMode={authMode} />
          </div>
        </section>

        <section
          ref={featuresRef}
          className={`landing-features${featuresVisible ? ' is-visible' : ''}`}
          aria-label="What Earmark does"
        >
          {FEATURES.map((f, i) => {
            const Icon = f.icon
            return (
              <div key={f.title} className="landing-feature" style={{ '--feature': f.color, '--i': i }}>
                <span className="landing-feature-icon">
                  <Icon size={20} />
                </span>
                <h2>{f.title}</h2>
                <p>{f.text}</p>
              </div>
            )
          })}
        </section>
      </main>

      <footer className="landing-footer">Made for everyday budgets · UGX</footer>
    </div>
  )
}
