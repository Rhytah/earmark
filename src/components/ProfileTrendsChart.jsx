import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { fmt } from '../lib/constants'
import { short } from '../lib/spendingInsights'

function TrendTooltip({ active, payload, income }) {
  const row = active && payload?.[0]?.payload
  if (!row) return null
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">{row.label} {row.month.slice(0, 4)}</div>
      {row.kind === 'past' && <div>{row.spent ? `Spent: UGX ${fmt(row.spent)}` : 'Nothing logged'}</div>}
      {row.kind === 'current' && (
        <>
          <div>So far: UGX {fmt(row.spent)}</div>
          {row.projected > 0 && <div>Projected: UGX {fmt(row.spent + row.projected)}</div>}
        </>
      )}
      {row.kind === 'next' && <div>Projected: UGX {fmt(row.projected)}</div>}
      {income > 0 && <div>Income: UGX {fmt(income)}</div>}
    </div>
  )
}

/** Monthly spending with projections (loaded on demand: recharts is large). */
export default function ProfileTrendsChart({ data, income }) {
  return (
    <div className="chart-wrap profile-trends-chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, left: 0, right: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="label" interval={0} tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis
            width={44}
            tick={{ fill: 'var(--muted)', fontSize: 10 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={short}
          />
          <Tooltip content={<TrendTooltip income={income} />} cursor={{ fill: 'var(--accent-dim)' }} />
          <Bar dataKey="spent" stackId="month" fill="var(--accent)" maxBarSize={24} radius={[4, 4, 0, 0]} />
          <Bar dataKey="projected" stackId="month" fill="var(--accent)" fillOpacity={0.35} maxBarSize={24} radius={[4, 4, 0, 0]} />
          {income > 0 && <ReferenceLine y={income} ifOverflow="extendDomain" stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="6 4" />}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
