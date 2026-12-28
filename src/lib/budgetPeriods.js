/**
 * Budget lines can be set per week, month, quarter or year. Every line also keeps
 * `amount` as its average per month, so code that thinks in months keeps working.
 *
 * A quarterly or yearly line is either spread (set a share aside every month) or due
 * (the whole amount lands in the months listed in `due_months`, 1 = January).
 *
 * `months` holds amounts for single months that differ from the usual plan
 * ({ '2026-12': 350000 }), for a month when income was different.
 */

export const PERIODS = [
  { id: 'week', label: 'Week', adjective: 'Weekly', per: 'a week', perMonth: 52 / 12 },
  { id: 'month', label: 'Month', adjective: 'Monthly', per: 'a month', perMonth: 1 },
  { id: 'quarter', label: 'Quarter', adjective: 'Quarterly', per: 'a quarter', perMonth: 1 / 3 },
  { id: 'year', label: 'Year', adjective: 'Yearly', per: 'a year', perMonth: 1 / 12 },
]

const PERIOD_BY_ID = Object.fromEntries(PERIODS.map((p) => [p.id, p]))
export const periodInfo = (id) => PERIOD_BY_ID[id] || PERIOD_BY_ID.month

export const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/** Lines that can be paid when due (a bill that comes a few times a year). */
export const canBeDue = (period) => period === 'quarter' || period === 'year'

/** Every third month from `start` (1–12): a quarterly bill's due months. */
export function quarterlyMonths(start) {
  const s = ((Number(start) || 1) - 1) % 3
  return [s + 1, s + 4, s + 7, s + 10]
}

function cleanMonths(raw) {
  if (!Array.isArray(raw)) return []
  return [...new Set(raw.map(Number).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].sort((a, b) => a - b)
}

/** Single-month amounts, newest 24 kept. */
function cleanOverrides(raw) {
  if (!raw || typeof raw !== 'object') return {}
  return Object.fromEntries(
    Object.entries(raw)
      .filter(([ym, n]) => /^\d{4}-(0[1-9]|1[0-2])$/.test(ym) && n !== null && Number(n) >= 0)
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, 24)
      .map(([ym, n]) => [ym, Math.round(Number(n))]),
  )
}

/** What a line plans for just this month, or null when it follows the usual plan. */
export const monthOverride = (line, ym) => cleanOverrides(line?.months)[ym] ?? null

/** Give a line its own amount for one month, or (null) put it back on the usual plan. */
export function withMonthOverride(line, ym, amount) {
  const months = { ...line.months }
  delete months[ym]
  if (amount !== null) months[ym] = amount
  const kept = cleanOverrides(months)
  const { months: _old, ...rest } = line
  return Object.keys(kept).length ? { ...rest, months: kept } : rest
}

/** Fill in the period fields; a line saved before periods existed is a monthly line. */
export function normalizeLine(line) {
  const period = PERIOD_BY_ID[line?.period] ? line.period : 'month'
  const monthly = Math.max(0, Number(line?.amount) || 0)
  const hasPeriodAmount = line?.period_amount !== undefined && line?.period_amount !== null && line?.period_amount !== ''
  const periodAmount = Math.max(
    0,
    hasPeriodAmount ? Number(line.period_amount) || 0 : Math.round(monthly / periodInfo(period).perMonth),
  )
  let dueMonths = canBeDue(period) ? cleanMonths(line?.due_months) : []
  if (period === 'year') dueMonths = dueMonths.slice(0, 1)
  if (period === 'quarter' && dueMonths.length) dueMonths = quarterlyMonths(dueMonths[0])
  const timing = canBeDue(period) && line?.timing === 'due' && dueMonths.length ? 'due' : 'spread'
  return {
    ...line,
    period,
    period_amount: periodAmount,
    timing,
    due_months: timing === 'due' ? dueMonths : [],
  }
}

/** Average per month (what `amount` holds). */
export function monthlyAverage(line) {
  const l = normalizeLine(line)
  return Math.round(l.period_amount * periodInfo(l.period).perMonth)
}

/** A line ready to save: normalised, with `amount` set to its monthly average. */
export function withMonthly(line) {
  const l = normalizeLine(line)
  return { ...l, amount: monthlyAverage(l) }
}

const monthNumber = (ym) => Number(String(ym).slice(5, 7))

/** What a line plans for one month ('YYYY-MM'): a due bill only counts in its due months. */
export function amountForMonth(line, ym) {
  const own = monthOverride(line, ym)
  return own ?? usualForMonth(line, ym)
}

/** The usual plan for a month, whatever was set for just that month. */
export function usualForMonth(line, ym) {
  const l = normalizeLine(line)
  if (l.timing === 'due') return l.due_months.includes(monthNumber(ym)) ? l.period_amount : 0
  return monthlyAverage(l)
}

/** The budget as one month sees it: each line's `amount` is what it plans for that month. */
export function budgetForMonth(budget, ym) {
  return (budget || []).map((line) => ({ ...line, amount: amountForMonth(line, ym) }))
}

// ── Dates ──────────────────────────────────────────────────────────────────

const pad = (n) => String(n).padStart(2, '0')
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const ymOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
const parse = (s) => {
  const [y, m, d] = String(s).split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}
const daysIn = (y, m0) => new Date(y, m0 + 1, 0).getDate()

/**
 * The stretch of time a view covers, for a date inside it ('YYYY-MM-DD').
 * Weeks run Monday to Sunday.
 */
export function periodRange(view, anchor) {
  const a = parse(anchor)
  const y = a.getFullYear()
  let start
  let end
  let label
  if (view === 'week') {
    start = new Date(y, a.getMonth(), a.getDate() - ((a.getDay() + 6) % 7))
    end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6)
    const sameMonth = start.getMonth() === end.getMonth()
    label = sameMonth
      ? `${start.getDate()}–${end.getDate()} ${MONTH_SHORT[end.getMonth()]}`
      : `${start.getDate()} ${MONTH_SHORT[start.getMonth()]} – ${end.getDate()} ${MONTH_SHORT[end.getMonth()]}`
  } else if (view === 'quarter') {
    const q = Math.floor(a.getMonth() / 3)
    start = new Date(y, q * 3, 1)
    end = new Date(y, q * 3 + 3, 0)
    label = `${MONTH_SHORT[q * 3]}–${MONTH_SHORT[q * 3 + 2]} ${y}`
  } else if (view === 'year') {
    start = new Date(y, 0, 1)
    end = new Date(y, 11, 31)
    label = String(y)
  } else {
    start = new Date(y, a.getMonth(), 1)
    end = new Date(y, a.getMonth() + 1, 0)
    label = `${MONTH_LONG[a.getMonth()]} ${y}`
  }

  const months = []
  for (let d = new Date(start.getFullYear(), start.getMonth(), 1); d <= end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    months.push(ymOf(d))
  }
  // How many days of each month fall inside (only partial for weeks).
  const daysByMonth = {}
  for (let d = new Date(start); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const k = ymOf(d)
    daysByMonth[k] = (daysByMonth[k] || 0) + 1
  }

  const step = (dir) => {
    if (view === 'week') return iso(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7 * dir))
    if (view === 'quarter') return iso(new Date(y, start.getMonth() + 3 * dir, 1))
    if (view === 'year') return iso(new Date(y + dir, 0, 1))
    return iso(new Date(y, a.getMonth() + dir, 1))
  }

  return {
    view,
    start: iso(start),
    end: iso(end),
    label,
    months,
    daysByMonth,
    prev: step(-1),
    next: step(1),
    /** How many months the view is worth (a week is 12/52 of one). */
    monthsWorth: view === 'week' ? 12 / 52 : months.length,
  }
}

// Unrounded, so twelve months of a weekly line add up to exactly 52 weeks.
function exactForMonth(l, ym) {
  const own = monthOverride(l, ym)
  if (own !== null) return own
  if (l.timing === 'due') return l.due_months.includes(monthNumber(ym)) ? l.period_amount : 0
  return l.period_amount * periodInfo(l.period).perMonth
}

/** What a line plans for a view (from periodRange). */
export function amountForRange(line, range) {
  const l = normalizeLine(line)
  if (range.view === 'week') {
    if (l.period === 'week' && range.months.every((ym) => monthOverride(l, ym) === null)) return l.period_amount
    // A week takes its days' share of each month it touches.
    let sum = 0
    for (const [ym, days] of Object.entries(range.daysByMonth)) {
      const [yy, mm] = ym.split('-').map(Number)
      sum += (exactForMonth(l, ym) * days) / daysIn(yy, mm - 1)
    }
    return Math.round(sum)
  }
  return Math.round(range.months.reduce((s, ym) => s + exactForMonth(l, ym), 0))
}

/** A short description of how a line is set: "UGX 100,000 a week", "due Jan, Apr, Jul, Oct". */
export function describeLine(line, fmt) {
  const l = normalizeLine(line)
  const base = `UGX ${fmt(l.period_amount)} ${periodInfo(l.period).per}`
  if (l.timing === 'due') {
    return `${base} · due ${l.due_months.map((m) => MONTH_SHORT[m - 1]).join(', ')}`
  }
  if (l.period === 'month') return base
  return `${base} · about UGX ${fmt(monthlyAverage(l))} a month`
}

/** Turn a monthly figure into the same figure for another period (for suggestions). */
export function fromMonthly(monthlyValue, period) {
  return Math.round((Number(monthlyValue) || 0) / periodInfo(period).perMonth)
}
