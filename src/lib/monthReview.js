/**
 * A month-in-review: how a month compares with the one before it.
 * Pure: pass the two months' expenses and income (already scoped to the space).
 */

import { isCarryOver } from './income'

function sum(rows) {
  return (rows || []).reduce((s, r) => s + (Number(r.amount) || 0), 0)
}

function byCategory(rows) {
  const map = new Map()
  for (const r of rows || []) map.set(r.category, (map.get(r.category) || 0) + (Number(r.amount) || 0))
  return map
}

export function pctChange(now, before) {
  if (!before) return now ? null : 0
  return Math.round(((now - before) / before) * 100)
}

/**
 * `expenses` are everyday spending; money put into savings comes separately, in `setAside`.
 * {
 *   spent, prevSpent, spentChange (%), income, prevIncome,
 *   setAside: money put into savings, saved (income − spent − setAside), savedRate (% of income not spent),
 *   changes: [{ category, now, before, diff }] biggest moves first (at most 5),
 *   newCategories: categories with spending this month but none last month,
 *   biggest: the 3 largest single expenses,
 *   overBudget: [{ category, spent, budget }] lines that went over,
 *   daysLogged: distinct days with an expense,
 *   empty: true when nothing was logged at all
 * }
 */
export function buildMonthReview({ expenses, prevExpenses, income, prevIncome, budget = [], setAside = 0 }) {
  const spent = sum(expenses)
  const prevSpent = sum(prevExpenses)
  // A carried-over leftover isn't new income; counting it would inflate "kept X%".
  const inc = sum((income || []).filter((r) => !isCarryOver(r)))
  const prevInc = sum((prevIncome || []).filter((r) => !isCarryOver(r)))

  const now = byCategory(expenses)
  const before = byCategory(prevExpenses)
  const cats = new Set([...now.keys(), ...before.keys()])
  const changes = [...cats]
    .map((category) => {
      const a = now.get(category) || 0
      const b = before.get(category) || 0
      return { category, now: a, before: b, diff: a - b }
    })
    .filter((c) => Math.abs(c.diff) >= 1)
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff) || x.category.localeCompare(y.category))
    .slice(0, 5)

  const newCategories = [...now.keys()].filter((c) => !before.has(c) && (prevExpenses || []).length > 0).sort()

  const biggest = [...(expenses || [])]
    .sort((a, b) => Number(b.amount) - Number(a.amount))
    .slice(0, 3)
    .map((e) => ({ id: e.id, description: e.description || e.category, category: e.category, amount: Number(e.amount), date: e.date }))

  const overBudget = (budget || [])
    .filter((b) => b.type !== 'savings' && Number(b.amount) > 0 && (now.get(b.category) || 0) > Number(b.amount))
    .map((b) => ({ category: b.category, spent: now.get(b.category), budget: Number(b.amount) }))
    .sort((a, b) => b.spent - b.budget - (a.spent - a.budget))

  return {
    spent,
    prevSpent,
    spentChange: pctChange(spent, prevSpent),
    income: inc,
    prevIncome: prevInc,
    setAside,
    saved: inc - spent - setAside,
    savedRate: inc > 0 ? Math.round(((inc - spent) / inc) * 100) : null,
    changes,
    newCategories,
    biggest,
    overBudget,
    daysLogged: new Set((expenses || []).map((e) => e.date)).size,
    empty: !(expenses || []).length && !(income || []).length && !setAside,
  }
}

/** The month before 'YYYY-MM'. */
export function previousMonth(month) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 2, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** First and last day of 'YYYY-MM'. */
export function monthBounds(month) {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(y, m, 0).getDate()
  const mm = String(m).padStart(2, '0')
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(last).padStart(2, '0')}` }
}
