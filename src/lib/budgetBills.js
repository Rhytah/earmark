import { amountForRange, canBeDue, monthlyAverage, normalizeLine, periodInfo, quarterlyMonths } from './budgetPeriods'
import { daysUntil, dueDate, monthlyEquivalent } from './recurringSchedule'

/**
 * How recurring bills sit in the budget. A bill belongs to the line named by its category.
 * What's been paid is already in that line's spending; what's still to pay isn't, so it's
 * worked out here from each bill's schedule. Pure: no database here.
 */

/** A bill's cycle and a view's length, in months, to tell when a bill is bigger than the view. */
const CYCLE = { weekly: 12 / 52, monthly: 1, quarterly: 3, yearly: 12 }
const FREQUENCY_PERIOD = { weekly: 'week', monthly: 'month', quarterly: 'quarter', yearly: 'year' }
/** How far from the due date a payment you typed in yourself can be and still be this bill. */
const NEAR_DAYS = { weekly: 3, monthly: 10, quarterly: 21, yearly: 21 }

const wordsOf = (s) => String(s || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
const toLocal = (date) => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const isLive = (bill) => bill.active && bill.kind === 'expense'

/** Paid by typing an expense instead of tapping Paid: same line, same name, about the same amount and date. */
function findTyped(bill, due, expenses, used) {
  const name = wordsOf(bill.name)
  const amount = Number(bill.amount) || 0
  return expenses.find((e) => {
    if (e.recurring_id || used.has(e.id) || e.category !== bill.category) return false
    if (Math.abs(daysUntil(due, toLocal(e.date))) > (NEAR_DAYS[bill.frequency] ?? 10)) return false
    if (Math.abs(Number(e.amount) - amount) > amount * 0.25) return false
    const words = new Set(wordsOf(e.description))
    return name.length > 0 && name.every((w) => words.has(w))
  })
}

/**
 * One bill in one stretch of time: { bill, paid: [{ date, amount }], unpaid: [{ due, amount, overdue }], next }.
 * An overdue bill counts now, whenever it was due. Past stretches only show what was paid.
 */
function billInRange(bill, expenses, range, today, used) {
  const inRange = (d) => d >= range.start && d <= range.end
  const paid = expenses
    .filter((e) => e.recurring_id === bill.id && inRange(e.date))
    .map((e) => ({ date: e.date, amount: Number(e.amount) || 0 }))
  const unpaid = []
  let next = null
  const isPast = range.end < today
  const isNow = !isPast && range.start <= today
  for (let k = 0; k < 400; k++) {
    const due = dueDate(bill.anchor_date, bill.frequency, (Number(bill.period_index) || 0) + k)
    if (due > range.end && due >= today) {
      next = due
      break
    }
    const typed = findTyped(bill, due, expenses, used)
    if (typed) {
      used.add(typed.id)
      if (inRange(typed.date)) paid.push({ date: typed.date, amount: Number(typed.amount) || 0 })
    } else if (!isPast && (inRange(due) || (isNow && due < range.start))) {
      unpaid.push({ due, amount: Number(bill.amount) || 0, overdue: due < today })
    }
  }
  paid.sort((a, b) => a.date.localeCompare(b.date))
  return { bill, paid, unpaid, next }
}

const sum = (list, f) => list.reduce((s, x) => s + f(x), 0)

/**
 * Bills by budget line for one view (from periodRange).
 * Returns { byLine: { [category]: { bills, toPay, monthly, short, lumpy } }, toPay }.
 *  - toPay: still to pay in the view
 *  - monthly: what the line's bills average a month; short: how much more that is than the line
 *  - lumpy: something to pay comes round less often than the view is long, like rent in a week
 */
export function billsByLine({ bills, budget, expenses, range, today }) {
  const lines = new Map((budget || []).map((b) => [b.category, b]))
  const used = new Set()
  const byLine = {}
  const live = (bills || []).filter(isLive)
  for (const bill of [...live].sort((a, b) => a.next_due.localeCompare(b.next_due))) {
    const row = (byLine[bill.category] ||= { bills: [], toPay: 0, monthly: 0, short: 0, lumpy: false })
    const state = billInRange(bill, expenses || [], range, today, used)
    row.bills.push(state)
    row.toPay += sum(state.unpaid, (u) => u.amount)
    row.monthly += monthlyEquivalent(bill)
    if (state.unpaid.length && CYCLE[bill.frequency] > range.monthsWorth + 0.01) row.lumpy = true
  }
  for (const [category, row] of Object.entries(byLine)) {
    row.monthly = Math.round(row.monthly)
    const line = lines.get(category)
    const gap = line ? row.monthly - monthlyAverage(line) : 0
    // Weekly and yearly amounts don't divide evenly into months; a few shillings isn't a shortfall.
    row.short = gap > Math.max(1, row.monthly * 0.005) ? gap : 0
  }
  return { byLine, toPay: sum(Object.values(byLine), (r) => r.toPay) }
}

/**
 * The Bills page's view of the budget: every line with bills, every "Bills & fixed costs"
 * line even without one, and bills whose category has no line (line: null).
 */
export function budgetForBills({ budget, byLine, expenses, range }) {
  const spent = {}
  for (const e of expenses || []) {
    if (e.date >= range.start && e.date <= range.end) spent[e.category] = (spent[e.category] || 0) + (Number(e.amount) || 0)
  }
  const row = (category, line) => ({
    category,
    line,
    planned: line ? amountForRange(line, range) : 0,
    spent: Math.round(spent[category] || 0),
    toPay: byLine[category]?.toPay ?? 0,
    short: byLine[category]?.short ?? 0,
    count: byLine[category]?.bills.length ?? 0,
  })
  const lines = (budget || []).filter((l) => byLine[l.category] || l.type === 'fixed')
  const known = new Set((budget || []).map((l) => l.category))
  return [
    ...lines.map((l) => row(l.category, l)),
    ...Object.keys(byLine).filter((c) => !known.has(c)).map((c) => row(c, null)),
  ].sort((a, b) => Number(b.count > 0) - Number(a.count > 0))
}

/** The line's own-period amount that covers bills averaging `monthly` a month. */
export function amountToCover(period, monthly) {
  return Math.ceil(monthly / periodInfo(period).perMonth - 1e-6)
}

/** A new budget line that fits these bills (all in one category that has no line yet). */
export function lineForBills(category, bills) {
  const [first] = bills
  const period = bills.length === 1 ? FREQUENCY_PERIOD[first.frequency] : 'month'
  const month = Number(first.next_due.slice(5, 7))
  return normalizeLine({
    category,
    type: 'fixed',
    period,
    period_amount: bills.length === 1 ? Number(first.amount) : amountToCover('month', sum(bills, monthlyEquivalent)),
    timing: canBeDue(period) ? 'due' : 'spread',
    due_months: period === 'quarter' ? quarterlyMonths(month) : [month],
  })
}

/** Categories to offer a line for: spending without one, and bills without one. */
export function withoutLine(offBudget, bills, budget) {
  const names = new Set((budget || []).map((b) => b.category))
  const rows = new Map(offBudget.map((o) => [o.category, { ...o, bills: [] }]))
  for (const bill of (bills || []).filter(isLive)) {
    if (names.has(bill.category)) continue
    if (!rows.has(bill.category)) rows.set(bill.category, { category: bill.category, spent: 0, bills: [] })
    rows.get(bill.category).bills.push(bill)
  }
  return [...rows.values()].sort((a, b) => Number(b.bills.length > 0) - Number(a.bills.length > 0) || b.spent - a.spent)
}
