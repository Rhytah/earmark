import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts'
import { categoryEmoji } from '../lib/categoryEmoji'
import { fmt } from '../lib/constants'
import { useCountUp } from '../lib/useCountUp'

const PALETTE = ['#7ba3ff', '#3dbe7a', '#ff8c5a', '#a78bfa', '#38bdf8', '#f472b6']
const PIE_SLICES = 6
const LIST_ROWS = 8

const short = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })

/**
 * "Where your money went": a donut and a list that work together. Hover (or tap)
 * a slice or a row to light it up and read it in the middle; tap again to open
 * that category's expenses.
 *
 * @param {Array}  categories  [{ category, total, color? }] biggest first
 * @param {string} month       'YYYY-MM' for the expenses link
 * @param {Array}  budget      budget lines, for colours
 */
export default function CategoryDonut({ categories, month, budget = [] }) {
  const navigate = useNavigate()
  const [active, setActive] = useState(null)

  const rows = useMemo(() => {
    const total = categories.reduce((s, c) => s + (Number(c.total) || 0), 0) || 1
    return categories.slice(0, LIST_ROWS).map((c, i) => ({
      name: c.category,
      value: Number(c.total) || 0,
      pct: Math.round(((Number(c.total) || 0) / total) * 100),
      color: c.color || budget.find((b) => b.category === c.category)?.color || PALETTE[i % PALETTE.length],
    }))
  }, [categories, budget])
  const total = useMemo(() => categories.reduce((s, c) => s + (Number(c.total) || 0), 0), [categories])
  const slices = rows.slice(0, PIE_SLICES)
  const focus = rows.find((r) => r.name === active)
  const shown = useCountUp(focus ? focus.value : total, 500)

  const linkFor = (name) => `/expenses?category=${encodeURIComponent(name)}&month=${month}`
  // Touch has no hover: the first tap lights a slice up, the second opens it.
  const tapSlice = (name) => (active === name ? navigate(linkFor(name)) : setActive(name))

  return (
    <div className="donut" onMouseLeave={() => setActive(null)}>
      <div className="donut-chart">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="name"
              innerRadius="62%"
              outerRadius="92%"
              paddingAngle={2}
              cornerRadius={4}
              stroke="none"
              isAnimationActive
              animationDuration={700}
              onMouseEnter={(_, i) => setActive(slices[i]?.name ?? null)}
              onClick={(_, i) => slices[i] && tapSlice(slices[i].name)}
            >
              {slices.map((s) => (
                <Cell
                  key={s.name}
                  fill={s.color}
                  className="donut-slice"
                  style={{ opacity: !active || active === s.name ? 1 : 0.3 }}
                />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="donut-center" aria-live="polite">
          {focus ? (
            <>
              <span className="donut-center-emoji" key={focus.name} aria-hidden>{categoryEmoji(focus.name)}</span>
              <span className="donut-center-label">{focus.name}</span>
              <strong>UGX {short.format(shown)}</strong>
              <span className="donut-center-pct">{focus.pct}% of spending</span>
            </>
          ) : (
            <>
              <span className="donut-center-label">Spent</span>
              <strong>UGX {short.format(shown)}</strong>
              <span className="donut-center-pct">{categories.length} categor{categories.length === 1 ? 'y' : 'ies'}</span>
            </>
          )}
        </div>
      </div>

      <div className="donut-list">
        {rows.map((r) => (
          <Link
            key={r.name}
            to={linkFor(r.name)}
            className={`breakdown-row${active === r.name ? ' is-active' : ''}${active && active !== r.name ? ' is-dim' : ''}`}
            onMouseEnter={() => setActive(r.name)}
            onFocus={() => setActive(r.name)}
            title={`See ${r.name} expenses`}
          >
            <span className="breakdown-row-emoji" style={{ '--cat': r.color }} aria-hidden>
              {categoryEmoji(r.name)}
            </span>
            <span className="breakdown-row-label">{r.name}</span>
            <span className="breakdown-row-bar">
              <span className="donut-bar">
                <span style={{ width: `${Math.max(3, r.pct)}%`, background: r.color }} />
              </span>
            </span>
            <span className="breakdown-row-pct" style={{ color: 'var(--muted)' }}>{r.pct}%</span>
            <span className="breakdown-row-amount">
              <strong>{fmt(r.value)}</strong>
            </span>
          </Link>
        ))}
        {categories.length > LIST_ROWS && (
          <Link to={`/expenses?month=${month}`} className="inline-link donut-more">
            {categories.length - LIST_ROWS} more categories
          </Link>
        )}
      </div>
    </div>
  )
}
