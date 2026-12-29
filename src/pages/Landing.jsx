import { useEffect, useRef, useState } from 'react'
import { Activity, Camera, Lock, Sparkles, X } from 'lucide-react'
import Login from './Login'
import { startDemo } from '../lib/demo'
import { OPEN_SIGNUP_KEY } from '../components/DemoBanner'
import { useCountUp } from '../lib/useCountUp'
import { shortAmount as short } from '../lib/constants'
import { isNativeApp } from '../lib/native'

const STEPS = [
  {
    emoji: '🎯',
    title: 'Set your monthly budget',
    text: 'Tell Earmark what comes in and split it into pots: groceries, transport, savings and the rest.',
  },
  {
    emoji: '✍️',
    title: 'Log spending as you go',
    text: 'Add an expense in a couple of taps, snap a receipt, or let it read your money SMS.',
  },
  {
    emoji: '🌱',
    title: 'See what’s left and grow',
    text: 'Know what you can still spend today, then move leftovers into goals at month end.',
  },
]

const FEATURES = [
  {
    icon: Sparkles,
    color: 'var(--accent)',
    title: 'See what’s left, at a glance',
    text: 'What you’ve spent today and this week, and how much remains for the month, right at the top of Home.',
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

// Sample figures for the phone, shaped like the top of Home (SpentTodaySection).
// They add up: ten days to go, so today's limit is (remaining + today) / 10.
const PREVIEW_MONEY = {
  today: 42000,
  todayLimit: 126000,
  week: 285000,
  weekLimit: 809000,
  remaining: 1218000,
  income: 1880000,
}

const PREVIEW_ROWS = [
  { name: 'Groceries', emoji: '🛒', pct: 60, color: '#ff8c5a' },
  { name: 'Transport', emoji: '🚌', pct: 63, color: '#38bdf8' },
  { name: 'Dining & misc', emoji: '🍽️', pct: 41, color: '#ffb347' },
  { name: 'Emergency fund', emoji: '🛟', pct: 100, color: '#10b981' },
]

const PREVIEW_TOASTS = [
  '✓ Added Market run · UGX 26,000',
  '🎯 Emergency fund is full!',
  '🔥 5-day no-spend streak',
  '✓ Added Boda to work · UGX 7,000',
]

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Cycles the little toast beside the preview, as if things are being logged. */
function usePreviewToast() {
  const [index, setIndex] = useState(0)
  useEffect(() => {
    if (reducedMotion()) return undefined
    const id = setInterval(() => setIndex((i) => (i + 1) % PREVIEW_TOASTS.length), 5200)
    return () => clearInterval(id)
  }, [])
  return index
}

/** True once the element has scrolled into view (its children then animate in). */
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

/** A phone-sized picture of the dashboard so visitors can see what they'll get. */
function AppPreview() {
  const today = useCountUp(PREVIEW_MONEY.today, 1900)
  const remaining = useCountUp(PREVIEW_MONEY.remaining, 2200)
  const toast = usePreviewToast()
  const month = new Date().toLocaleString('en-US', { month: 'long' })
  return (
    <div className="landing-visual" aria-hidden>
      <div className="landing-phone">
        <div className="landing-phone-notch" />
        <div className="landing-phone-head">
          <span>Good morning 👋</span>
          <b>{month}</b>
        </div>
        <div className="landing-preview-mood">🎉 Ahead of pace</div>
        <div className="landing-phone-hero">
          <small>Spent today</small>
          <div className="landing-preview-amount">
            <small>UGX</small> {short(today)}
          </div>
          <div className="landing-preview-bar">
            <i style={{ width: `${(PREVIEW_MONEY.today / PREVIEW_MONEY.todayLimit) * 100}%`, background: 'var(--accent)' }} />
          </div>
          <div className="landing-preview-foot">
            <span>of {short(PREVIEW_MONEY.todayLimit)}</span>
            <span>{short(PREVIEW_MONEY.todayLimit - PREVIEW_MONEY.today)} left</span>
          </div>
        </div>
        <div className="landing-phone-tiles">
          <div>
            <small>This week</small>
            <b>
              <small>UGX</small> {short(PREVIEW_MONEY.week)}
            </b>
            <small>of {short(PREVIEW_MONEY.weekLimit)}</small>
          </div>
          <div>
            <small>Remaining</small>
            <b style={{ color: 'var(--green)' }}>
              <small>UGX</small> {short(remaining)}
            </b>
            <small>of {short(PREVIEW_MONEY.income)} this month</small>
          </div>
        </div>
        <div className="landing-phone-title">Budget</div>
        <div className="landing-preview-rows">
          {PREVIEW_ROWS.map((row, i) => (
            <div key={row.name} className="landing-preview-row">
              <span>
                {row.emoji} {row.name}
              </span>
              <div className="landing-preview-bar">
                <i style={{ width: `${row.pct}%`, background: row.color, animationDelay: `${0.5 + i * 0.12}s` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="landing-chip landing-chip--private">🔒 Only you see this</div>
      <div key={toast} className={`landing-chip landing-chip--toast${toast ? ' is-next' : ''}`}>
        {PREVIEW_TOASTS[toast]}
      </div>
    </div>
  )
}

/** "Try it with sample data": signs in to a throwaway demo account. */
function DemoLink({ label = '👀 Just looking? Try it with sample data' }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const tryDemo = async () => {
    setBusy(true)
    setError('')
    try {
      await startDemo()
    } catch (err) {
      setError(err.message || 'Could not start the demo')
      setBusy(false)
    }
  }
  return (
    <>
      <button type="button" className="landing-demo" onClick={tryDemo} disabled={busy}>
        {busy ? 'Setting up the demo…' : label}
      </button>
      {error && <p className="landing-demo-error">{error}</p>}
    </>
  )
}

/** Sign in / sign up in a dialog over the page (a bottom sheet on phones). */
function AuthDialog({ mode, onClose }) {
  const dialogRef = useRef(null)
  useEffect(() => {
    const opener = document.activeElement
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    // Focus the first field, falling back to the dialog itself.
    const first = dialogRef.current?.querySelector('input')
    ;(first || dialogRef.current)?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
      opener?.focus?.()
    }
  }, [onClose])

  return (
    <div className="landing-auth-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        className="landing-auth-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'signup' ? 'Create your account' : 'Sign in'}
        tabIndex={-1}
      >
        <button type="button" className="landing-auth-close" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
        <Login embedded initialMode={mode} />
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

const reveal = (visible) => `landing-reveal${visible ? ' is-visible' : ''}`

/**
 * initialAuth opens the sign in / sign up dialog straight away. In the phone app
 * it opens on sign in anyway: people there came to use the app, not to read about it.
 */
export default function Landing({ initialAuth = null }) {
  const [authMode, setAuthMode] = useState(() => {
    // Coming from the demo's "Create my own account": open straight on sign up.
    if (readOpenSignup()) return 'signup'
    return initialAuth || (isNativeApp ? 'signin' : null)
  })
  const [stepsRef, stepsVisible] = useReveal()
  const [featuresRef, featuresVisible] = useReveal()
  const [bandRef, bandVisible] = useReveal()
  const [closeAuth] = useState(() => () => setAuthMode(null))

  return (
    <div className="landing">
      <header className="landing-nav">
        <div className="landing-brand">
          <span className="landing-brand-icon" aria-hidden>💰</span> Earmark
        </div>
        <button type="button" className="landing-nav-link" onClick={() => setAuthMode('signin')}>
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
              <button type="button" className="landing-cta" onClick={() => setAuthMode('signup')}>
                Get started — it’s free
              </button>
              <button type="button" className="landing-cta-ghost" onClick={() => setAuthMode('signin')}>
                I already have an account
              </button>
            </div>
            <DemoLink />
          </div>
          <AppPreview />
        </section>

        <section className="landing-section" aria-labelledby="how-title">
          <div className="landing-section-head">
            <p className="landing-eyebrow">How it works</p>
            <h2 id="how-title" className="landing-section-title">
              A budget in three calm steps
            </h2>
          </div>
          <ol ref={stepsRef} className={`landing-steps ${reveal(stepsVisible)}`}>
            {STEPS.map((s, i) => (
              <li key={s.title} className="landing-step" style={{ '--i': i }}>
                <span className="landing-step-num">{i + 1}</span>
                <span className="landing-step-emoji" aria-hidden>
                  {s.emoji}
                </span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="landing-section" aria-labelledby="features-title">
          <div className="landing-section-head">
            <p className="landing-eyebrow">Why Earmark</p>
            <h2 id="features-title" className="landing-section-title">
              Everything in one calm place
            </h2>
          </div>
          <div ref={featuresRef} className={`landing-features ${reveal(featuresVisible)}`}>
            {FEATURES.map((f, i) => {
              const Icon = f.icon
              return (
                <div key={f.title} className="landing-feature" style={{ '--feature': f.color, '--i': i }}>
                  <span className="landing-feature-icon">
                    <Icon size={20} />
                  </span>
                  <h3>{f.title}</h3>
                  <p>{f.text}</p>
                </div>
              )
            })}
          </div>
        </section>

        <section ref={bandRef} className={`landing-band ${reveal(bandVisible)}`} aria-labelledby="band-title">
          <h2 id="band-title" className="landing-band-title">
            Start your first budget in two minutes
          </h2>
          <p className="landing-band-text">Free, private, and made for everyday budgets in UGX.</p>
          <div className="landing-band-actions">
            <button type="button" className="landing-band-cta" onClick={() => setAuthMode('signup')}>
              Get started — it’s free
            </button>
            <DemoLink label="Or try it with sample data" />
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <span className="landing-footer-brand">
          <span aria-hidden>💰</span> Earmark
        </span>
        <span>Made for everyday budgets · UGX</span>
      </footer>

      {authMode && <AuthDialog key={authMode} mode={authMode} onClose={closeAuth} />}
    </div>
  )
}
