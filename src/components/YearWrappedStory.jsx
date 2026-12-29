import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, X } from 'lucide-react'
import { categoryEmoji } from '../lib/categoryEmoji'
import { celebrateOnce } from '../lib/celebrate'
import { fmtUGX, shortAmount } from '../lib/constants'
import { useCountUp } from '../lib/useCountUp'

const monthName = (i) => new Date(2026, i, 1).toLocaleDateString('en-GB', { month: 'long' })
const dayName = (i) => new Date(2026, 1, 1 + i).toLocaleDateString('en-GB', { weekday: 'long' }) // 1 Feb 2026 is a Sunday
const dateText = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
const plural = (n, one) => `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`

function Money({ value }) {
  const shown = useCountUp(value)
  return (
    <strong className="wrapped-big" title={fmtUGX(value)}>
      <small>UGX</small> {shortAmount(shown)}
    </strong>
  )
}

function MonthBars({ months, top }) {
  return (
    <ul className="wrapped-bars">
      {months.map((m) => (
        <li key={m.month} className={m.month === top.month ? 'is-top' : ''} title={`${monthName(m.month)}: ${fmtUGX(m.spent)}`}>
          <i style={{ height: `${(m.spent / top.spent) * 100}%`, animationDelay: `${m.month * 0.05}s` }} aria-hidden />
          <span aria-hidden>{monthName(m.month)[0]}</span>
          <span className="sr-only">{monthName(m.month)}: {fmtUGX(m.spent)}</span>
        </li>
      ))}
    </ul>
  )
}

/** The pages worth showing for this year; one without its figure is left out. */
function buildSlides(w, budget) {
  const emoji = (category) => categoryEmoji(category, budget.find((b) => b.category === category))
  const top = w.categories[0]
  return [
    {
      key: 'start',
      body: (
        <>
          <span className="wrapped-emoji" aria-hidden>🎁</span>
          <h2 className="wrapped-title">Your {w.year}{w.inProgress ? ' so far' : ''}</h2>
          <p>You logged {plural(w.count, 'expense')} on {plural(w.daysLogged, 'day')}. Here’s what they say.</p>
        </>
      ),
    },
    {
      key: 'total',
      body: (
        <>
          <p>In {w.year} you spent</p>
          <Money value={w.total} />
          <p>The biggest one: {w.biggest.name}, {fmtUGX(w.biggest.amount)} on {dateText(w.biggest.date)}.</p>
        </>
      ),
    },
    {
      key: 'categories',
      body: (
        <>
          <span className="wrapped-emoji" aria-hidden>{emoji(top.category)}</span>
          <p>The biggest share went to</p>
          <h2 className="wrapped-title">{top.category}</h2>
          <ol className="wrapped-list">
            {w.categories.map((c) => (
              <li key={c.category}>
                <span>{emoji(c.category)} {c.category}</span>
                <strong>{shortAmount(c.amount)} · {c.pct}%</strong>
              </li>
            ))}
          </ol>
        </>
      ),
    },
    w.months.filter((m) => m.spent > 0).length > 1 && {
      key: 'months',
      body: (
        <>
          <p>Your biggest month was</p>
          <h2 className="wrapped-title">{monthName(w.topMonth.month)}</h2>
          <p>{fmtUGX(w.topMonth.spent)}</p>
          <MonthBars months={w.months} top={w.topMonth} />
          {w.quietMonth && <p>{monthName(w.quietMonth.month)} was the quietest, at {fmtUGX(w.quietMonth.spent)}.</p>}
        </>
      ),
    },
    w.favourite && {
      key: 'favourite',
      body: (
        <>
          <span className="wrapped-emoji" aria-hidden>🔁</span>
          <p>You kept coming back to</p>
          <h2 className="wrapped-title">{w.favourite.name}</h2>
          <p>{w.favourite.count} times, {fmtUGX(w.favourite.amount)} in all.</p>
          {w.weekday && <p>{dayName(w.weekday.day)} was your busiest day for spending.</p>}
        </>
      ),
    },
    w.setAside > 0 && {
      key: 'saved',
      body: (
        <>
          <span className="wrapped-emoji" aria-hidden>🌱</span>
          <p>And you put away</p>
          <Money value={w.setAside} />
          <p>That’s still yours: savings, investments and goals, less what you took out.</p>
        </>
      ),
    },
    {
      key: 'recap',
      body: (
        <>
          <h2 className="wrapped-title">{w.year}, wrapped</h2>
          <dl className="wrapped-recap">
            <div><dt>Spent</dt><dd>UGX {shortAmount(w.total)}</dd></div>
            {w.setAside > 0 && <div><dt>Put away</dt><dd>UGX {shortAmount(w.setAside)}</dd></div>}
            <div><dt>Top category</dt><dd>{top.category}</dd></div>
            <div><dt>Biggest month</dt><dd>{monthName(w.topMonth.month)}</dd></div>
            {w.streak > 1 && <div><dt>Longest logging streak</dt><dd>{w.streak} days</dd></div>}
          </dl>
          <p>Here’s to {w.year + 1}. 🎉</p>
        </>
      ),
    },
  ].filter(Boolean)
}

/** The year as a full-screen story: tap through it, or use the arrow keys. */
export default function YearWrappedStory({ wrapped, budget = [], onClose }) {
  const slides = useMemo(() => buildSlides(wrapped, budget), [wrapped, budget])
  const [index, setIndex] = useState(0)
  const dialogRef = useRef(null)
  const lastIndex = slides.length - 1
  const at = Math.min(index, lastIndex)
  const last = at === lastIndex

  useEffect(() => {
    const opener = document.activeElement
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    dialogRef.current?.focus()
    return () => {
      document.body.style.overflow = overflow
      opener?.focus?.()
    }
  }, [])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(lastIndex, i + 1))
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1))
      if (e.key === 'Tab') {
        // Keep the focus in the story while it covers the page.
        const buttons = [...dialogRef.current.querySelectorAll('button:not(:disabled)')]
        const from = buttons.indexOf(document.activeElement)
        e.preventDefault()
        buttons[(from + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lastIndex, onClose])

  useEffect(() => {
    if (last && !wrapped.inProgress) celebrateOnce(`wrapped:${wrapped.year}`)
  }, [last, wrapped.inProgress, wrapped.year])

  return createPortal(
    <div
      ref={dialogRef}
      className={`wrapped wrapped--${slides[at].key}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Your ${wrapped.year} Wrapped`}
      tabIndex={-1}
    >
      <div className="wrapped-top">
        <div className="wrapped-steps" aria-hidden>
          {slides.map((s, i) => (
            <i key={s.key} className={i <= at ? 'is-done' : ''} />
          ))}
        </div>
        <button type="button" className="wrapped-close" onClick={onClose} aria-label="Close">
          <X size={20} />
        </button>
      </div>

      <section key={slides[at].key} className="wrapped-slide" aria-live="polite">
        {slides[at].body}
      </section>

      <div className="wrapped-nav">
        <button type="button" className="wrapped-back" onClick={() => setIndex(at - 1)} disabled={at === 0} aria-label="Back">
          <ArrowLeft size={20} />
        </button>
        <button type="button" className="wrapped-next" onClick={() => (last ? onClose() : setIndex(at + 1))}>
          {last ? 'Done' : 'Next'} {!last && <ArrowRight size={18} aria-hidden />}
        </button>
      </div>
    </div>,
    document.body,
  )
}
