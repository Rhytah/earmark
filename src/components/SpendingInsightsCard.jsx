import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, ChevronRight, Coins, Gauge, Receipt, Repeat, ScanLine, TrendingDown, TrendingUp } from 'lucide-react'
import { short } from '../lib/spendingInsights'
import { Card, SectionTitle, Spinner } from './UI'

const ICONS = {
  gauge: Gauge,
  'trend-up': TrendingUp,
  'trend-down': TrendingDown,
  repeat: Repeat,
  coins: Coins,
  calendar: CalendarDays,
  receipt: Receipt,
}

const TONE = {
  good: 'var(--green)',
  warn: 'var(--amber)',
  bad: 'var(--red)',
  neutral: 'var(--accent)',
}

function expensesLink(month, to = {}) {
  const params = new URLSearchParams({ month })
  if (to.category) params.set('category', to.category)
  if (to.q) params.set('q', to.q)
  return `/expenses?${params}`
}

function Change({ pct }) {
  if (pct == null || Math.abs(pct) < 10) return null
  const up = pct > 0
  return (
    <span className="insight-change" style={{ color: up ? 'var(--red)' : 'var(--green)' }}>
      {up ? <TrendingUp size={11} aria-hidden /> : <TrendingDown size={11} aria-hidden />}
      {up ? '+' : ''}
      {pct}% vs usual
    </span>
  )
}

/**
 * Where the money goes, what you buy most, and your habits — in plain words.
 * `embedded`: render just one tab's content (`tab`) inside someone else's card.
 */
export default function SpendingInsightsCard({ insights, loading, showWhere = true, embedded = false, tab: tabProp }) {
  const [ownTab, setTab] = useState(showWhere ? 'where' : 'buy')
  const tab = embedded ? tabProp : ownTab

  if (embedded && loading) return <Spinner />
  if (embedded && !insights?.hasData) {
    return <p className="insights-empty">Log a few expenses this month and this fills in.</p>
  }
  if (loading) {
    return (
      <Card className="insights-card">
        <SectionTitle>Your spending</SectionTitle>
        <Spinner />
      </Card>
    )
  }
  if (!insights?.hasData) return null

  const { month, total, categories, items, shops, habits, hasItemDetail } = insights
  const top = categories[0]
  const maxCat = top?.amount || 1
  const maxItem = items[0]?.amount || 1

  const body = (
    <>
      {tab === 'where' && (
        <div className="insights-list">
          {categories.slice(0, 6).map((c) => (
            <Link key={c.category} to={expensesLink(month, { category: c.category })} className="insight-bar-row">
              <div className="insight-bar-top">
                <span className="insight-bar-name">
                  <span className="breakdown-row-dot" style={{ background: c.color || 'var(--muted)' }} />
                  {c.category}
                </span>
                <span className="insight-bar-amount">
                  <Change pct={c.changePct} />
                  <strong>UGX {short(c.amount)}</strong>
                  <span className="insight-bar-pct">{c.pct}%</span>
                </span>
              </div>
              <div className="insight-bar-track">
                <div
                  className="insight-bar-fill"
                  style={{ width: `${Math.max(3, (c.amount / maxCat) * 100)}%`, background: c.color || 'var(--accent)' }}
                />
              </div>
            </Link>
          ))}
          {categories.length > 6 && (
            <Link to={expensesLink(month)} className="insights-more">
              {categories.length - 6} more categories <ChevronRight size={13} />
            </Link>
          )}
        </div>
      )}

      {tab === 'buy' && (
        <div className="insights-list">
          {items.length === 0 ? (
            <p className="insights-empty">Add descriptions to your expenses to see what you buy most.</p>
          ) : (
            items.map((it) => (
              <Link key={it.name} to={expensesLink(month, { q: it.name })} className="insight-bar-row">
                <div className="insight-bar-top">
                  <span className="insight-bar-name">{it.name}</span>
                  <span className="insight-bar-amount">
                    {it.count > 1 && <span className="insight-bar-pct">{it.count}×</span>}
                    <strong>UGX {short(it.amount)}</strong>
                  </span>
                </div>
                <div className="insight-bar-track">
                  <div className="insight-bar-fill" style={{ width: `${Math.max(3, (it.amount / maxItem) * 100)}%` }} />
                </div>
              </Link>
            ))
          )}
          {shops.length > 0 && (
            <div className="insights-shops">
              <span>Top shops:</span>
              {shops.slice(0, 4).map((s) => (
                <Link key={s.name} to={expensesLink(month, { q: s.name })} className="insights-chip">
                  {s.name} · {short(s.amount)}
                </Link>
              ))}
            </div>
          )}
          {!hasItemDetail && (
            <Link to="/expenses?scan=1" className="insights-tip">
              <ScanLine size={14} aria-hidden /> Scan receipts to see each item you buy, not just the shop.
            </Link>
          )}
        </div>
      )}

      {tab === 'habits' && (
        <div className="insights-habits">
          {habits.length === 0 ? (
            <p className="insights-empty">Log a few more expenses and your habits will show up here.</p>
          ) : (
            habits.map((h) => {
              const Icon = ICONS[h.icon] || Gauge
              const content = (
                <>
                  <span className="insight-habit-icon" style={{ color: TONE[h.tone], background: `color-mix(in srgb, ${TONE[h.tone]} 14%, transparent)` }}>
                    <Icon size={16} aria-hidden />
                  </span>
                  <span className="insight-habit-text">
                    <strong>{h.title}</strong>
                    <span>{h.text}</span>
                  </span>
                  {h.to && <ChevronRight size={14} className="insight-habit-chevron" aria-hidden />}
                </>
              )
              return h.to ? (
                <Link key={h.id} to={expensesLink(month, h.to)} className="insight-habit">
                  {content}
                </Link>
              ) : (
                <div key={h.id} className="insight-habit">
                  {content}
                </div>
              )
            })
          )}
        </div>
      )}
    </>
  )

  if (embedded) return body
  return (
    <Card className="insights-card">
      <div className="insights-head">
        <div>
          <SectionTitle style={{ marginBottom: 2 }}>Your spending</SectionTitle>
          {top && (
            <p className="insights-lede">
              Most of your money goes to <strong style={{ color: top.color || 'var(--text)' }}>{top.category}</strong>,{' '}
              {top.pct}% of UGX {short(total)}.
            </p>
          )}
        </div>
      </div>

      <div className="insights-tabs" role="tablist" aria-label="Spending insights">
        {[
          showWhere && ['where', 'Where it goes'],
          ['buy', 'What you buy'],
          ['habits', `Habits${habits.length ? ` (${habits.length})` : ''}`],
        ].filter(Boolean).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'active' : ''}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {body}
    </Card>
  )
}
