import { Link } from 'react-router-dom'
import { fmtUGX, shortAmount as short } from '../lib/constants'
import { useCountUp } from '../lib/useCountUp'
import { Card } from './UI'

const barColor = (spent, limit) =>
  spent > limit ? 'var(--red)' : spent > limit * 0.85 ? 'var(--amber)' : 'var(--accent)'

function BigAmount({ value, color }) {
  const shown = useCountUp(value)
  return (
    <strong className="spent-amount" title={fmtUGX(value)} style={color ? { color } : undefined}>
      <small>UGX</small> {short(shown)}
    </strong>
  )
}

function LimitBar({ spent, limit, label }) {
  const pct = limit > 0 ? (spent / limit) * 100 : spent > 0 ? 100 : 0
  return (
    <div
      className="spent-bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(100, Math.round(pct))}
      aria-valuetext={`${fmtUGX(spent)} of ${fmtUGX(limit)}`}
    >
      <div style={{ width: `${Math.min(100, pct)}%`, background: barColor(spent, limit) }} />
    </div>
  )
}

/**
 * Top of Home: how much today, how much this week, how much remains.
 * Any other month has no today or week, so it shows that month's spending instead.
 *
 * @param {object} p
 * @param {number} p.income  money logged for the month; expected income isn't money to spend
 * @param {number} [p.expectedIncome]  what's expected while nothing is logged yet, for the reminder
 * @param {null | {day: number, week: number}} p.soFar  spent today / this week; null for another month
 * @param {null | {day: {budget: number}, week: {budget: number}}} p.allowance  the limits; null without income
 */
export default function SpentTodaySection({ soFar, allowance, monthLabel, monthSpent, income, expectedIncome = 0, remaining, loading }) {
  const hasIncome = income > 0
  const spent = soFar ? soFar.day : monthSpent
  const limit = soFar ? allowance?.day.budget : hasIncome ? income : undefined
  const hasLimit = !loading && limit !== undefined
  const title = soFar ? 'Spent today' : `Spent in ${monthLabel}`
  const weekLimit = allowance?.week.budget
  const weekOver = soFar && weekLimit !== undefined && soFar.week > weekLimit

  return (
    <section className="spent-section" aria-label="Spending at a glance">
      <Card className="spent-card spent-card--main">
        <h2 className="spent-label">{title}</h2>
        <BigAmount value={spent} />
        {hasLimit && (
          <>
            <LimitBar spent={spent} limit={limit} label={title} />
            <div className="spent-foot">
              <span>of {short(limit)}</span>
              <span style={spent > limit ? { color: 'var(--red)' } : undefined}>
                {spent > limit ? `${short(spent - limit)} over` : `${short(limit - spent)} left`}
              </span>
            </div>
          </>
        )}
        {!loading && (!hasIncome || expectedIncome > 0) && (
          <p className="spent-of">
            <Link to="/income" className="inline-link">Log your income</Link>{' '}
            {soFar ? 'to see what you can spend.' : `for ${monthLabel} to see what was left.`}
            {soFar && expectedIncome > 0 && ` The UGX ${short(expectedIncome)} you expect counts once you log it.`}
          </p>
        )}
      </Card>

      {soFar && (
        <Card className="spent-card">
          <h2 className="spent-label">This week</h2>
          <BigAmount value={soFar.week} color={weekOver ? 'var(--red)' : undefined} />
          {!loading && weekLimit !== undefined && <span className="spent-of">of {short(weekLimit)}</span>}
        </Card>
      )}

      {hasIncome && (
        <Card className="spent-card">
          <h2 className="spent-label">{remaining < 0 ? 'Over income' : 'Remaining'}</h2>
          <BigAmount value={Math.abs(remaining)} color={remaining < 0 ? 'var(--red)' : 'var(--green)'} />
          <span className="spent-of">
            of {short(income)} {soFar ? 'this month' : `in ${monthLabel}`}
          </span>
        </Card>
      )}
    </section>
  )
}
