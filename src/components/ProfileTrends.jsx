import { lazy, Suspense } from 'react'
import { Link } from 'react-router-dom'
import { TrendingDown, TrendingUp } from 'lucide-react'
import { fmt } from '../lib/constants'
import { short } from '../lib/spendingInsights'
import { Card, SectionTitle, Spinner } from './UI'

const TrendsChart = lazy(() => import('./ProfileTrendsChart'))

const monthsText = (n) => (n === 1 ? 'month' : `${n} months`)

function headline({ overall }) {
  if (!overall) return 'Once you have two full months logged, you can see how your spending is changing.'
  const { direction, changePct, span, recent, before } = overall
  if (direction === 'steady') return `Your spending is steady, at about UGX ${short(recent)} a month.`
  return (
    `Your spending is ${direction}${changePct != null ? ` ${Math.abs(changePct)}%` : ''}: about UGX ${short(recent)} a month over the last ` +
    `${monthsText(span)}, against UGX ${short(before)} in the ${monthsText(span)} before.`
  )
}

function Tile({ label, value, sub, tone }) {
  return (
    <div className="profile-trends-tile">
      <span className="profile-trends-tile-label">{label}</span>
      <strong style={tone ? { color: tone } : undefined}>{value}</strong>
      <span className="profile-trends-tile-sub">{sub}</span>
    </div>
  )
}

function MonthTile({ thisMonth, daysLeft }) {
  if (!thisMonth) return <Tile label="This month" value="Not yet" sub="Log a week of expenses to see where the month is heading." />
  const { total, low, high, spent, basis } = thisMonth
  const range = high - low >= 10_000 && daysLeft > 0
  return (
    <Tile
      label="This month, by the end"
      value={`UGX ${short(total)}`}
      sub={
        range
          ? `Likely between ${short(low)} and ${short(high)}. UGX ${short(spent)} so far.`
          : basis === 'pace'
            ? `At your pace so far. UGX ${short(spent)} spent already.`
            : `UGX ${short(spent)} so far.`
      }
    />
  )
}

function OutlookTile({ outlook, nextMonth, income, includesSavings }) {
  if (outlook) {
    const over = outlook.total < 0
    return (
      <Tile
        label={`Over the next ${outlook.months} months`}
        value={`UGX ${short(Math.abs(outlook.total))} ${over ? 'short' : 'left over'}`}
        tone={over ? 'var(--red)' : 'var(--green)'}
        sub={`If this keeps up${includesSavings ? ', counting what you log as savings' : ''}: about UGX ${short(Math.abs(outlook.monthly))} ${over ? 'more than' : 'less than'} your income each month.`}
      />
    )
  }
  return (
    <Tile
      label="Months ahead"
      value="Not yet"
      sub={nextMonth != null && !income ? 'Add your income in Settings to see what you would have left.' : 'This needs at least one full month of expenses.'}
    />
  )
}

function Movers({ movers }) {
  return (
    <section>
      <h3 className="spending-profile-panel-title">What&apos;s changing</h3>
      <ul className="profile-trends-list">
        {movers.map((m) => {
          const up = m.direction === 'up'
          const Icon = up ? TrendingUp : TrendingDown
          // Putting more into savings is good news; spending more isn't.
          const good = up === m.isSavings
          return (
            <li key={m.category}>
              <span className="profile-trends-name">
                <span className="breakdown-row-dot" style={{ background: m.color || 'var(--muted)' }} />
                {m.category}
              </span>
              <span className="profile-trends-detail">
                {short(m.before)} to {short(m.recent)} a month
              </span>
              <span className="profile-trends-change" style={{ color: good ? 'var(--green)' : 'var(--red)' }}>
                <Icon size={13} aria-hidden />
                {m.changePct == null ? 'New' : `${up ? '+' : ''}${m.changePct}%`}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function AtRisk({ rows, month }) {
  return (
    <section>
      <h3 className="spending-profile-panel-title">Likely to go over budget this month</h3>
      <ul className="profile-trends-list">
        {rows.map((r) => (
          <li key={r.category}>
            <Link to={`/expenses?${new URLSearchParams({ month, category: r.category })}`} className="profile-trends-name">
              <span className="breakdown-row-dot" style={{ background: r.color || 'var(--muted)' }} />
              {r.category}
            </Link>
            <span className="profile-trends-detail">
              heading for {short(r.projected)}, budget {short(r.budget)}
            </span>
            <span className="profile-trends-change" style={{ color: r.alreadyOver ? 'var(--red)' : 'var(--amber)' }}>
              {r.alreadyOver ? 'Over already' : `+${short(r.overBy)}`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Trends and projections on the profile page (from buildSpendingTrends). */
export default function ProfileTrends({ trends }) {
  if (!trends?.hasData) return null
  const { chart, income, movers, atRisk, finishedCount, month } = trends
  const hasProjection = chart.some((c) => c.projected > 0)

  return (
    <Card className="profile-page-panel profile-trends">
      <SectionTitle>Trends and projections</SectionTitle>
      <p className="insights-lede">{headline(trends)}</p>

      <div className="profile-trends-tiles">
        <MonthTile thisMonth={trends.thisMonth} daysLeft={trends.daysLeft} />
        <OutlookTile outlook={trends.outlook} nextMonth={trends.nextMonth} income={income} includesSavings={trends.includesSavings} />
      </div>

      {chart.length > 1 && (
        <>
          <p className="chart-caption profile-trends-legend">
            <span><span className="chart-swatch" style={{ background: 'var(--accent)' }} /> Spent</span>
            {hasProjection && (
              <span><span className="chart-swatch" style={{ background: 'var(--accent)', opacity: 0.35 }} /> Projected</span>
            )}
            {income > 0 && (
              <span><span className="profile-trends-dash" /> Your income, UGX {short(income)}</span>
            )}
          </p>
          <Suspense fallback={<Spinner />}>
            <TrendsChart data={chart} income={income} />
          </Suspense>
          <details className="profile-trends-table">
            <summary>See the numbers</summary>
            <table>
              <thead>
                <tr><th scope="col">Month</th><th scope="col">Spent</th><th scope="col">Projected total</th></tr>
              </thead>
              <tbody>
                {chart.map((c) => (
                  <tr key={c.month}>
                    <th scope="row">{c.label} {c.month.slice(0, 4)}</th>
                    <td>{c.kind === 'next' || (c.kind === 'past' && !c.spent) ? '–' : fmt(c.spent)}</td>
                    <td>{c.projected > 0 ? fmt(c.spent + c.projected) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}

      {atRisk.length > 0 && <AtRisk rows={atRisk} month={month} />}
      {movers.length > 0 && <Movers movers={movers} />}

      <p className="profile-trends-note">
        {finishedCount
          ? `Projections are estimates from your last ${monthsText(finishedCount)}: what you've spent so far, plus what you usually spend in the rest of the month.`
          : 'Projections are rough until you have a full month logged.'}
      </p>
    </Card>
  )
}
