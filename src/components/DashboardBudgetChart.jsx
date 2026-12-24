import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts'
import { fmt } from '../lib/constants'

/** Neutral bar colour for budget targets — readable in light and dark themes. */
const BUDGET_BAR = '#94a3b866'

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">{label}</div>
      {payload.map(p => (
        <div key={p.name} style={{ color: p.color }}>
          {p.name}: UGX {fmt(p.value)}
        </div>
      ))}
    </div>
  )
}

/** Dashboard budget vs actual bars (loaded on demand — recharts is large). */
export default function DashboardBudgetChart({ data, narrow }) {
  return (
    <>
    <p className="chart-caption">
      <span className="chart-swatch" style={{ background: BUDGET_BAR }} /> Budget
      <span className="chart-swatch chart-swatch-actual" /> Actual
    </p>
    <div className="chart-wrap" style={narrow ? { height: Math.max(260, data.length * 44) } : undefined}>
      <ResponsiveContainer width="100%" height="100%">
        {narrow ? (
          <BarChart data={data} layout="vertical" barCategoryGap="22%" margin={{ left: 0, right: 8 }}>
            <XAxis type="number" tick={{ fill: 'var(--muted)', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
            <YAxis type="category" dataKey="name" width={92} tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
            <Tooltip content={<CustomTooltip />} />
            <Bar dataKey="Budget" fill={BUDGET_BAR} radius={[0, 4, 4, 0]} />
            <Bar dataKey="Actual" fill="var(--accent)" radius={[0, 4, 4, 0]}>
              {data.map((entry, i) => (
                <Cell key={i} fill={entry.color} />
              ))}
            </Bar>
          </BarChart>
        ) : (
          <BarChart data={data} barCategoryGap="22%">
            <XAxis dataKey="name" interval={0} tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: 'var(--muted)', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
            <Tooltip content={<CustomTooltip />} />
            <Bar dataKey="Budget" fill={BUDGET_BAR} radius={[4, 4, 0, 0]} />
            <Bar dataKey="Actual" fill="var(--accent)" radius={[4, 4, 0, 0]}>
              {data.map((entry, i) => (
                <Cell key={i} fill={entry.color} />
              ))}
            </Bar>
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
    </>
  )
}
