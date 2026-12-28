import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { useAppSettings } from '../context/useAppSettings'
import { billsByLine, budgetForBills } from '../lib/budgetBills'
import { periodInfo, periodRange } from '../lib/budgetPeriods'
import { categoryEmoji } from '../lib/categoryEmoji'
import { fmt } from '../lib/constants'
import { useExpensesHistory } from '../lib/hooks'
import { incomeSummary } from '../lib/income'
import { FREQUENCIES } from '../lib/recurringSchedule'
import { Card, SectionTitle } from './UI'

const localToday = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const PERIOD_FREQUENCY = Object.fromEntries(['week', 'month', 'quarter', 'year'].map((p, i) => [p, FREQUENCIES[i].value]))

/**
 * The Budget side of your bills, on the Bills page: this month's plan and spending for each
 * line that has bills, and what bills take out of your income.
 */
export default function BillsBudgetCard({ bills, monthlyOut, onAddBill }) {
  const { settings } = useAppSettings()
  const { expenses, loading } = useExpensesHistory(2)
  const budget = settings.budget
  const income = incomeSummary(settings).total

  const rows = useMemo(() => {
    const today = localToday()
    const range = periodRange('month', today)
    const { byLine } = billsByLine({ bills, budget, expenses, range, today })
    return budgetForBills({ budget, byLine, expenses, range })
  }, [bills, budget, expenses])

  if (loading || !rows.length) return null
  return (
    <>
      <SectionTitle>In your budget this month</SectionTitle>
      {income > 0 && monthlyOut > 0 && (
        <p className="shared-muted bills-income">
          Bills take about UGX {fmt(monthlyOut)} of your UGX {fmt(income)} monthly income ({Math.round((monthlyOut / income) * 100)}%).
        </p>
      )}
      <Card style={{ padding: 0, overflow: 'hidden', marginBottom: '1rem' }}>
        {rows.map(({ category, line, planned, spent, toPay, short, count }) => {
          const free = planned - spent - toPay
          return (
            <div key={category} className="bills-line">
              <Link to={`/budget?line=${encodeURIComponent(category)}`} className="budget-line">
                <span className="budget-line-emoji" aria-hidden style={{ '--line': line?.color || 'var(--accent)' }}>
                  {categoryEmoji(category, line)}
                </span>
                <span className="budget-line-main">
                  <span className="budget-line-top">
                    <strong>{category}</strong>
                    <span className="budget-line-planned">{line ? `UGX ${fmt(planned)}` : 'No budget'}</span>
                  </span>
                  {line && (
                    <span className="budget-bar" aria-hidden>
                      <i style={{ width: `${planned > 0 ? Math.min(100, (spent / planned) * 100) : 0}%`, background: spent > planned ? 'var(--red)' : line.color || 'var(--accent)' }} />
                    </span>
                  )}
                  <span className="budget-line-bottom">
                    <span>
                      spent UGX {fmt(spent)}
                      {toPay > 0 && ` · UGX ${fmt(toPay)} to pay`}
                    </span>
                    {line && free >= 0 && (planned > 0 ? <span className="budget-left">UGX {fmt(free)} free</span> : <span>nothing planned</span>)}
                  </span>
                  {!line && <span className="item-note is-warn">Not in your budget yet. Tap to add a line.</span>}
                  {short > 0 && <span className="item-note is-warn">Bills are UGX {fmt(short)} a month more than this line. Tap to raise it.</span>}
                </span>
              </Link>
              {count === 0 && (
                <button
                  type="button"
                  className="bills-line-add"
                  onClick={() =>
                    onAddBill({
                      name: category,
                      category,
                      amount: line.period_amount ?? line.amount,
                      frequency: PERIOD_FREQUENCY[periodInfo(line.period).id],
                    })
                  }
                >
                  <Plus size={13} aria-hidden /> No bill in this line yet. Add one
                </button>
              )}
            </div>
          )
        })}
      </Card>
    </>
  )
}
