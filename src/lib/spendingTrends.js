/**
 * Spending trends and projections for the profile page: how the months compare, where
 * this month is heading, and what the next months look like if nothing changes.
 *
 * Trends only compare finished months. A month in progress always looks low, so it gets
 * a projection instead: what's spent so far plus what you usually spend after this day.
 */
import { amountForMonth, MONTH_SHORT } from './budgetPeriods'

const pad = (n) => String(n).padStart(2, '0')
const monthOf = (date) => String(date || '').slice(0, 7)
const dayOf = (date) => Number(String(date || '').slice(8, 10))
const amountOf = (e) => Number(e.amount) || 0
const sum = (list) => list.reduce((s, n) => s + n, 0)
const mean = (list) => (list.length ? sum(list) / list.length : 0)

/** Months to look ahead for "if this keeps up". */
export const OUTLOOK_MONTHS = 6
/** Smaller moves than these are ordinary month-to-month noise. */
const MIN_CHANGE_PCT = 10
const MIN_CHANGE = 10_000
/** With no finished month to learn from, wait this many days before guessing. */
const MIN_PACE_DAYS = 7

function median(list) {
  if (!list.length) return 0
  const s = [...list].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

const monthLabel = (month) => MONTH_SHORT[Number(month.slice(5, 7)) - 1]

/** Recent finished months against the ones before: 3 vs 3 when there are six, 1 vs 1 when there are two. */
function compareMonths(values) {
  const span = Math.min(3, Math.floor(values.length / 2))
  if (!span) return null
  const recent = mean(values.slice(-span))
  const before = mean(values.slice(-span * 2, -span))
  const diff = recent - before
  const changePct = before > 0 ? Math.round((diff / before) * 100) : null
  const steady = Math.abs(diff) < MIN_CHANGE || (changePct != null && Math.abs(changePct) < MIN_CHANGE_PCT)
  return {
    span,
    recent: Math.round(recent),
    before: Math.round(before),
    diff: Math.round(diff),
    changePct,
    direction: steady ? 'steady' : diff > 0 ? 'up' : 'down',
  }
}

/**
 * Where the month ends up. `past` holds one list of rows per finished month.
 * Returns null when there's too little to go on.
 */
function projectMonth(current, past, { day, days }) {
  const spent = sum(current.filter((e) => dayOf(e.date) <= day).map(amountOf))
  // Already logged with a later date, e.g. rent entered ahead of time.
  const ahead = sum(current.filter((e) => dayOf(e.date) > day).map(amountOf))

  if (past.length) {
    const rest = past.map((rows) => sum(rows.filter((e) => dayOf(e.date) > day).map(amountOf)))
    const at = (more) => Math.round(spent + Math.max(ahead, more))
    return { spent, total: at(median(rest)), low: at(Math.min(...rest)), high: at(Math.max(...rest)), basis: 'history' }
  }

  if (day < MIN_PACE_DAYS || !current.length) return null
  // First month: count big one-offs (rent, fees) once and spread the rest over the days.
  const bigLimit = Math.max(200_000, spent * 0.2)
  const everyday = sum(current.filter((e) => dayOf(e.date) <= day && amountOf(e) < bigLimit).map(amountOf))
  const total = Math.round(spent + Math.max(ahead, (everyday / day) * (days - day)))
  return { spent, total, low: total, high: total, basis: 'pace' }
}

/**
 * @param {object[]} expenses  the current month and the months before it
 * @param {object}   opts      { today?: Date, income?: number a month, budget?: lines }
 */
export function buildSpendingTrends(expenses, { today = new Date(), income = 0, budget = [] } = {}) {
  const month = `${today.getFullYear()}-${pad(today.getMonth() + 1)}`
  const clock = { day: today.getDate(), days: new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate() }
  const rows = (expenses || []).filter((e) => amountOf(e) > 0 && monthOf(e.date) <= month)
  if (!rows.length) return { hasData: false }

  const byMonth = new Map()
  for (const e of rows) {
    const m = monthOf(e.date)
    if (!byMonth.has(m)) byMonth.set(m, [])
    byMonth.get(m).push(e)
  }
  const current = byMonth.get(month) || []

  // Months with nothing logged weren't tracked, so they don't count as spending nothing.
  let finished = [...byMonth.keys()].filter((m) => m < month).sort()
  // Someone who started tracking mid-month has only part of that first month.
  if (finished.length > 1 && Math.min(...byMonth.get(finished[0]).map((e) => dayOf(e.date))) > 7) {
    finished = finished.slice(1)
  }
  const pastRows = finished.map((m) => byMonth.get(m))
  const pastTotals = pastRows.map((list) => sum(list.map(amountOf)))

  const thisMonth = projectMonth(current, pastRows, clock)
  const usual = pastTotals.length ? Math.round(mean(pastTotals.slice(-3))) : null

  // Next month: the average of the latest three months, this one included as projected.
  const basis = [...pastTotals, ...(thisMonth ? [thisMonth.total] : [])].slice(-3)
  const nextMonth = basis.length >= 2 ? Math.round(mean(basis)) : null
  const outlook =
    income > 0 && nextMonth != null
      ? { months: OUTLOOK_MONTHS, monthly: Math.round(income - nextMonth), total: Math.round((income - nextMonth) * OUTLOOK_MONTHS) }
      : null

  // ---- chart: every month from the first one, gaps included, then next month ----
  const chart = []
  for (let m = finished[0] || month; m < month; m = addMonths(m, 1)) {
    chart.push({ month: m, label: monthLabel(m), spent: sum((byMonth.get(m) || []).map(amountOf)), projected: 0, kind: 'past' })
  }
  const spentNow = thisMonth?.spent ?? sum(current.map(amountOf))
  chart.push({
    month,
    label: monthLabel(month),
    spent: spentNow,
    projected: thisMonth ? thisMonth.total - spentNow : 0,
    kind: 'current',
  })
  if (nextMonth != null) {
    const next = addMonths(month, 1)
    chart.push({ month: next, label: monthLabel(next), spent: 0, projected: nextMonth, kind: 'next' })
  }

  // ---- categories ----
  const lines = new Map((budget || []).map((b) => [b.category, b]))
  const names = [...new Set([...pastRows.flat(), ...current].map((e) => e.category))]
  const categories = names.map((category) => {
    const mine = (list) => list.filter((e) => e.category === category)
    const line = lines.get(category)
    return {
      category,
      color: line?.color,
      isSavings: line?.type === 'savings',
      trend: compareMonths(pastRows.map((list) => sum(mine(list).map(amountOf)))),
      projection: projectMonth(mine(current), pastRows.map(mine), clock),
      budget: line ? amountForMonth(line, month) : 0,
    }
  })

  const movers = categories
    .filter((c) => c.trend && c.trend.direction !== 'steady')
    .sort((a, b) => Math.abs(b.trend.diff) - Math.abs(a.trend.diff))
    .slice(0, 5)
    .map(({ category, color, isSavings, trend }) => ({ category, color, isSavings, ...trend }))

  // Spending lines likely to end the month over budget (saving more than planned is fine).
  // A pace says little about one category (a subscription is paid once), so without
  // finished months only lines that are over already count.
  const atRisk = categories
    .filter((c) => !c.isSavings && c.budget > 0 && c.projection)
    .map((c) => (c.projection.basis === 'pace' ? { ...c, projection: { ...c.projection, total: c.projection.spent } } : c))
    .filter((c) => c.projection.total > c.budget * 1.05)
    .map(({ category, color, budget: planned, projection }) => ({
      category,
      color,
      budget: planned,
      spent: projection.spent,
      projected: projection.total,
      overBy: projection.total - planned,
      alreadyOver: projection.spent > planned,
    }))
    .sort((a, b) => b.overBy - a.overBy)
    .slice(0, 4)

  return {
    hasData: true,
    month,
    daysLeft: clock.days - clock.day,
    finishedCount: finished.length,
    income,
    usual,
    overall: compareMonths(pastTotals),
    thisMonth,
    nextMonth,
    outlook,
    includesSavings: categories.some((c) => c.isSavings),
    chart,
    movers,
    atRisk,
  }
}
