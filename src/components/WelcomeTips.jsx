import { useRef, useState } from 'react'
import { ArrowRight, Camera, MessageSquareText, Plus, Target, TrendingUp } from 'lucide-react'
import { nativePlatform } from '../lib/native'

const canReadSms = nativePlatform === 'android'

function RingArt() {
  const r = 34
  const c = 2 * Math.PI * r
  return (
    <div className="welcome-mock welcome-mock-ring">
      <svg viewBox="0 0 88 88" width="88" height="88" aria-hidden>
        <circle cx="44" cy="44" r={r} fill="none" stroke="currentColor" strokeOpacity="0.15" strokeWidth="9" />
        <circle
          cx="44"
          cy="44"
          r={r}
          fill="none"
          stroke="var(--green)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${c * 0.62} ${c}`}
          transform="rotate(-90 44 44)"
          className="welcome-ring-arc"
        />
      </svg>
      <div>
        <div className="welcome-mock-label">Left to spend</div>
        <div className="welcome-mock-amount">UGX 1,240,000</div>
        <div className="welcome-mock-sub">🎉 Ahead of pace this month</div>
      </div>
    </div>
  )
}

function LogArt() {
  return (
    <div className="welcome-stack">
      <div className="welcome-mock welcome-mock-row">
        <span className="welcome-dot" style={{ background: '#ff8c5a' }} />
        <span className="welcome-row-name">Lunch at the café<small>Food · Mobile money</small></span>
        <strong>UGX 12,000</strong>
      </div>
      <div className="welcome-mock welcome-mock-row welcome-mock-row-2">
        <span className="welcome-dot" style={{ background: '#38bdf8' }} />
        <span className="welcome-row-name">Boda to work<small>Transport · Cash</small></span>
        <strong>UGX 5,000</strong>
      </div>
      <div className="welcome-actions">
        <span className="welcome-fab"><Plus size={26} strokeWidth={2.5} /></span>
        <span className="welcome-chip"><Camera size={15} /> Snap a receipt</span>
      </div>
    </div>
  )
}

function SmsArt() {
  return (
    <div className="welcome-stack">
      <div className="welcome-bubble">
        <span className="welcome-bubble-from">MTN MoMo</span>
        You have sent UGX 50,000 to JANE N. on 26/11. Fee UGX 1,000…
      </div>
      <div className="welcome-arrow" aria-hidden>↓</div>
      <div className="welcome-mock welcome-mock-row">
        <span className="welcome-dot" style={{ background: '#a78bfa' }} />
        <span className="welcome-row-name">Sent to Jane N.<small>Expense · ready to import</small></span>
        <strong>UGX 51,000</strong>
      </div>
    </div>
  )
}

function GoalsArt() {
  const goals = [
    { name: 'Emergency fund', pct: 72, color: 'var(--green)' },
    { name: 'New laptop', pct: 45, color: 'var(--accent)' },
    { name: 'Gym · 3× a week', pct: 88, color: 'var(--amber)' },
  ]
  return (
    <div className="welcome-mock welcome-mock-goals">
      {goals.map((g) => (
        <div key={g.name}>
          <div className="welcome-goal-head">
            <span>{g.name}</span>
            <span>{g.pct}%</span>
          </div>
          <div className="welcome-bar">
            <span style={{ width: `${g.pct}%`, background: g.color }} />
          </div>
        </div>
      ))}
    </div>
  )
}

const SLIDES = [
  {
    key: 'left',
    tint: 'var(--green)',
    icon: TrendingUp,
    title: 'Know what’s left, at a glance',
    text: 'One number that matters: what you can still spend this month, with a ring that fills as the month goes.',
    art: RingArt,
  },
  {
    key: 'log',
    tint: 'var(--accent)',
    icon: Plus,
    title: 'Log spending in seconds',
    text: 'Tap + to add an expense, or snap a receipt and let Earmark read it for you.',
    art: LogArt,
  },
  {
    key: 'sms',
    tint: 'var(--purple)',
    icon: MessageSquareText,
    title: canReadSms ? 'Import your MoMo & bank SMS' : 'Paste your MoMo & bank SMS',
    text: canReadSms
      ? 'Earmark finds your MTN MoMo, Airtel Money and bank messages and turns them into expenses and income. You choose what to import.'
      : 'Copy MTN MoMo, Airtel Money or bank messages into Earmark and it turns them into expenses and income for you.',
    art: SmsArt,
  },
  {
    key: 'goals',
    tint: 'var(--amber)',
    icon: Target,
    title: 'Budgets & goals that stick',
    text: 'Set a budget, save toward goals, and get gentle nudges that help good habits last.',
    art: GoalsArt,
  },
]

/** First-launch tips in the app: a few swipeable cards, then on to sign in. */
export default function WelcomeTips({ onDone }) {
  const trackRef = useRef(null)
  const [index, setIndex] = useState(0)
  const last = index === SLIDES.length - 1

  const goTo = (i) => {
    const el = trackRef.current
    if (!el) return
    el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' })
  }

  const onScroll = () => {
    const el = trackRef.current
    if (!el || !el.clientWidth) return
    const i = Math.round(el.scrollLeft / el.clientWidth)
    if (i !== index) setIndex(Math.max(0, Math.min(SLIDES.length - 1, i)))
  }

  return (
    <div className="welcome" role="region" aria-roledescription="carousel" aria-label="Welcome to Earmark">
      <div className="welcome-top">
        <span className="welcome-brand">
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden>
            <rect width="32" height="32" rx="8" fill="var(--accent)" />
            <path d="M8 20.5c0-4.5 3.5-8 8-8s8 3.5 8 8" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" fill="none" />
            <circle cx="16" cy="11" r="3.5" fill="#fff" />
          </svg>
          Earmark
        </span>
        {!last && (
          <button type="button" className="welcome-skip" onClick={onDone}>
            Skip
          </button>
        )}
      </div>

      <div className="welcome-track" ref={trackRef} onScroll={onScroll}>
        {SLIDES.map((s, i) => {
          const Art = s.art
          const Icon = s.icon
          return (
            <section
              key={s.key}
              className={`welcome-slide${i === index ? ' welcome-slide-active' : ''}`}
              style={{ '--tint': s.tint }}
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${SLIDES.length}`}
              aria-hidden={i !== index}
            >
              <div className="welcome-art">
                <Art />
              </div>
              <div className="welcome-copy">
                <span className="welcome-icon" aria-hidden>
                  <Icon size={18} />
                </span>
                <h2>{s.title}</h2>
                <p>{s.text}</p>
              </div>
            </section>
          )
        })}
      </div>

      <div className="welcome-bottom">
        <div className="welcome-dots" role="tablist" aria-label="Tips">
          {SLIDES.map((s, i) => (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={`Tip ${i + 1}`}
              className={i === index ? 'welcome-dot-btn active' : 'welcome-dot-btn'}
              onClick={() => goTo(i)}
            />
          ))}
        </div>
        <button type="button" className="welcome-next" onClick={() => (last ? onDone() : goTo(index + 1))}>
          {last ? 'Get started' : 'Next'} <ArrowRight size={18} />
        </button>
      </div>
    </div>
  )
}
