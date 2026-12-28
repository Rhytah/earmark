import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownRight, ArrowUpRight, CalendarCheck } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { useAppSettings } from '../context/useAppSettings'
import { useSpace } from '../context/useSpace'
import { useExpensesRange, useIncomeRange, useInvestmentsRange } from '../lib/hooks'
import { fmt } from '../lib/constants'
import { buildMonthReview, monthBounds, previousMonth } from '../lib/monthReview'
import { movesInMonth, setAsideMoves, splitMoney } from '../lib/setAside'
import { useSavingsGoals } from '../lib/useSavingsGoals'
import { Card, SectionTitle, Spinner } from './UI'
import { budgetForMonth } from '../lib/budgetPeriods'

function Change({ value, invert = false }) {
  if (value == null) return null
  if (value === 0) return <span className="review-change">same as before</span>
  // For spending, up is bad; for saving, up is good.
  const good = invert ? value > 0 : value < 0
  const Icon = value > 0 ? ArrowUpRight : ArrowDownRight
  return (
    <span className={`review-change ${good ? 'review-good' : 'review-bad'}`}>
      <Icon size={13} /> {Math.abs(value)}%
    </span>
  )
}

/**
 * How a month went compared with the month before.
 * compact: the Dashboard teaser shown in the first week of a month.
 */
export default function MonthReviewCard({ month, compact = false }) {
  const { settings } = useAppSettings()
  const prev = previousMonth(month)
  const range = { start: monthBounds(prev).start, end: monthBounds(month).end }
  const { expenses, loading } = useExpensesRange(range.start, range.end)
  const { entries, loading: incomeLoading } = useIncomeRange(range.start, range.end)
  const { activeSpaceId } = useSpace()
  const { transactions, loading: investmentsLoading } = useInvestmentsRange(range.start, range.end)
  const { goals, loading: goalsLoading } = useSavingsGoals()

  const review = useMemo(() => {
    const inMonth = (r) => String(r.date).startsWith(month)
    const inPrev = (r) => String(r.date).startsWith(prev)
    const moves = movesInMonth(setAsideMoves({ transactions: activeSpaceId ? [] : transactions, goals, settings }), month)
    const now = splitMoney({ expenses: expenses.filter(inMonth), moves, settings })
    return buildMonthReview({
      expenses: now.spending,
      setAside: now.setAside,
      prevExpenses: splitMoney({ expenses: expenses.filter(inPrev), settings }).spending,
      income: entries.filter(inMonth),
      prevIncome: entries.filter(inPrev),
      budget: budgetForMonth(settings.budget, month),
    })
  }, [expenses, entries, transactions, goals, activeSpaceId, month, prev, settings])

  const title = `Your ${format(parseISO(`${month}-01`), 'MMMM')} in review`
  if (loading || incomeLoading || investmentsLoading || goalsLoading) return compact ? null : <Spinner />
  if (review.empty) {
    return compact ? null : (
      <Card style={{ marginBottom: '1rem' }}>
        <SectionTitle>{title}</SectionTitle>
        <p className="shared-muted" style={{ margin: 0 }}>Nothing was logged that month.</p>
      </Card>
    )
  }

  const top = review.changes[0]

  if (compact) {
    return (
      <Card style={{ marginBottom: '1rem' }} className="review-teaser">
        <div className="review-teaser-row">
          <CalendarCheck size={18} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700 }}>{title}</div>
            <div className="shared-muted">
              Spent UGX {fmt(review.spent)} <Change value={review.spentChange} />
              {review.savedRate != null && ` · kept ${review.savedRate}% of income`}
              {top && ` · biggest change: ${top.category} ${top.diff > 0 ? '+' : '−'}UGX ${fmt(Math.abs(top.diff))}`}
            </div>
          </div>
          <Link to={`/reports?review=${month}`} className="inline-link">See it</Link>
        </div>
      </Card>
    )
  }

  return (
    <Card style={{ marginBottom: '1rem' }} className="review-card">
      <SectionTitle>{title}</SectionTitle>
      <div className="review-stats">
        <div>
          <div className="review-label">Spent</div>
          <div className="review-value">UGX {fmt(review.spent)}</div>
          <Change value={review.spentChange} />
        </div>
        {review.setAside !== 0 && (
          <div>
            <div className="review-label">{review.setAside > 0 ? 'Set aside' : 'Taken from savings'}</div>
            <div className="review-value">UGX {fmt(Math.abs(review.setAside))}</div>
          </div>
        )}
        <div>
          <div className="review-label">Income logged</div>
          <div className="review-value">UGX {fmt(review.income)}</div>
        </div>
        <div>
          <div className="review-label">{review.saved >= 0 ? 'Left over' : 'Overspent'}</div>
          <div className="review-value" style={{ color: review.saved >= 0 ? 'var(--green)' : 'var(--red)' }}>
            UGX {fmt(Math.abs(review.saved))}
          </div>
          {review.savedRate != null && <span className="shared-muted">kept {review.savedRate}% of income</span>}
        </div>
      </div>

      {review.changes.length > 0 && (
        <>
          <div className="shared-field-label">Biggest changes vs {format(parseISO(`${prev}-01`), 'MMMM')}</div>
          <ul className="shared-list">
            {review.changes.map((c) => (
              <li key={c.category}>
                <span className="shared-list-main">
                  <strong>{c.category}</strong>
                  <span className="shared-muted">UGX {fmt(c.before)} → UGX {fmt(c.now)}</span>
                </span>
                <span className={c.diff > 0 ? 'review-bad' : 'review-good'} style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                  {c.diff > 0 ? '+' : '−'}UGX {fmt(Math.abs(c.diff))}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {review.overBudget.length > 0 && (
        <p className="form-note form-note-warn" style={{ marginTop: 12 }}>
          Over budget: {review.overBudget.map((o) => `${o.category} (UGX ${fmt(o.spent - o.budget)} over)`).join(', ')}.
        </p>
      )}

      {review.biggest.length > 0 && (
        <>
          <div className="shared-field-label" style={{ marginTop: 12 }}>Largest expenses</div>
          <ul className="shared-list">
            {review.biggest.map((b) => (
              <li key={b.id}>
                <span className="shared-list-main">
                  <span>{b.description}</span>
                  <span className="shared-muted">{b.category} · {format(parseISO(b.date), 'MMM d')}</span>
                </span>
                <strong>UGX {fmt(b.amount)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="shared-muted" style={{ marginTop: 12, marginBottom: 0 }}>
        Logged on {review.daysLogged} day{review.daysLogged === 1 ? '' : 's'}
        {review.newCategories.length ? ` · new this month: ${review.newCategories.join(', ')}` : ''}.
      </p>
    </Card>
  )
}
