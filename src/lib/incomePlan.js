/**
 * When income isn't what the budget was planned on: notice it, and suggest a new plan.
 *
 * Bills are never changed. When there's less money, everyday spending goes down first
 * (lines you usually underspend before the others), then savings. When there's more,
 * the extra is suggested for the emergency fund and goals. Pure: no storage or network.
 */
import { amountForMonth, fromMonthly, monthlyAverage, normalizeLine, withMonthly, withMonthOverride } from './budgetPeriods'
import { createExtraIncomeRow, incomeSummary, isCarryOver, normalizeExtraIncome } from './income'

/** Differences smaller than this aren't worth asking about. */
export const MIN_CHANGE = 10_000
const MIN_CHANGE_SHARE = 0.03
const STEP = 1000

const clean = (s) => String(s || '').trim().toLowerCase()
const amountOf = (r) => Number(r.amount) || 0
const sum = (list) => list.reduce((s, n) => s + n, 0)

/** Expected income by source against what was logged in the month. */
function sourcesFor(settings, entries) {
  const logged = new Map()
  for (const e of entries || []) {
    if (isCarryOver(e)) continue
    const k = clean(e.source) || 'other'
    if (!logged.has(k)) logged.set(k, { label: String(e.source || 'Other').trim(), amount: 0 })
    logged.get(k).amount += amountOf(e)
  }
  const { salary, extraSources } = incomeSummary(settings)
  const expected = [
    { id: 'salary', label: 'Salary', expected: salary },
    ...extraSources.map((r) => ({ id: r.id, label: r.label, expected: r.amount })),
  ].filter((r) => r.expected > 0)

  const taken = new Set()
  for (const r of expected) {
    const k = clean(r.label)
    if (logged.has(k) && !taken.has(k)) {
      taken.add(k)
      r.logged = logged.get(k).amount
    }
  }
  // Pay logged under another name ("Other") still counts as that pay when the amount is close.
  for (const r of expected.filter((x) => x.logged === undefined)) {
    const hit = [...logged].find(([k, v]) => !taken.has(k) && Math.abs(v.amount - r.expected) <= r.expected * 0.25)
    if (!hit) continue
    taken.add(hit[0])
    r.logged = hit[1].amount
  }
  const added = [...logged].filter(([k]) => !taken.has(k)).map(([, v]) => ({ id: null, label: v.label, expected: 0, logged: v.amount }))
  return [...expected, ...added]
}

/**
 * What a month's income looks like, from what's logged so far. Sources that haven't
 * paid yet are still expected, unless the month is over.
 */
export function projectedIncome(settings, entries, { month, currentMonth }) {
  const sources = sourcesFor(settings, entries)
  const expected = sum(sources.map((s) => s.expected))
  const logged = sum(sources.map((s) => s.logged || 0))
  if (!logged) return { expected, logged, projected: expected, sources }
  const waiting = month >= currentMonth ? sum(sources.filter((s) => s.logged === undefined).map((s) => s.expected)) : 0
  return { expected, logged, projected: logged + waiting, sources }
}

/** The difference worth asking about, or null: { expected, projected, diff, sources }. */
export function incomeChange(settings, entries, months) {
  const p = projectedIncome(settings, entries, months)
  const diff = Math.round(p.projected - p.expected)
  if (!(p.expected > 0) || !p.logged || Math.abs(diff) < Math.max(MIN_CHANGE, p.expected * MIN_CHANGE_SHARE)) return null
  return { ...p, projected: Math.round(p.projected), diff }
}

/** Take `need` from rows in proportion to their room, in whole thousands where possible. */
function takeFrom(rows, need, amounts) {
  let left = need
  const total = sum(rows.map((r) => r.room))
  if (total <= 0 || left <= 0) return left
  const wanted = Math.min(left, total)
  for (const r of rows) {
    if (left <= 0) break
    const cut = Math.min(r.room, left, Math.ceil((wanted * (r.room / total)) / STEP) * STEP)
    amounts[r.category] -= cut
    left -= cut
  }
  return left
}

/** Split `extra` evenly over lines, whole thousands first, the last one taking the rest. */
function giveTo(categories, extra, amounts) {
  let left = extra
  categories.forEach((c, i) => {
    const share = i === categories.length - 1 ? left : Math.floor(left / (categories.length - i) / STEP) * STEP
    amounts[c] += share
    left -= share
  })
}

/**
 * A suggested plan for `income`.
 *   scope      'month' (only `month`) or 'ongoing' (the usual plan, as monthly averages)
 *   usual      category → average spent a month lately (missing = no history)
 *   spent      category → already spent or set aside this month; a month's plan never goes below it
 *   extraLines savings lines to offer extra money to, best first
 *   diff       how much more (or less) income there is than expected
 * Returns { rows: [{ line, type, before, after }], planned, plannedBefore, short }.
 */
export function suggestPlan({ budget, month, scope, income, diff, usual = {}, spent = {}, extraLines = [] }) {
  const before = {}
  for (const line of budget) before[line.category] = scope === 'month' ? amountForMonth(line, month) : monthlyAverage(line)
  const amounts = { ...before }
  const floor = (c) => (scope === 'month' ? Math.max(0, spent[c] || 0) : 0)
  const plannedBefore = sum(Object.values(before))
  let need = Math.max(0, plannedBefore - income)

  if (need > 0 && diff < 0) {
    const everyday = budget.filter((l) => l.type !== 'fixed' && l.type !== 'savings').map((l) => l.category)
    const savings = budget.filter((l) => l.type === 'savings').map((l) => l.category)
    const room = (list, low) => list.map((category) => ({ category, room: Math.max(0, amounts[category] - low(category)) })).filter((r) => r.room > 0)
    // 1. What you plan but usually don't spend. 2. Up to half of everyday plans. 3. Savings.
    need = takeFrom(room(everyday.filter((c) => usual[c] !== undefined), (c) => Math.max(usual[c], floor(c))), need, amounts)
    need = takeFrom(room(everyday, (c) => Math.max(before[c] / 2, floor(c))), need, amounts)
    need = takeFrom(room(savings, floor), need, amounts)
  } else if (diff > 0) {
    const extra = Math.min(diff, income - plannedBefore)
    const lines = extraLines.filter((c) => c in amounts)
    if (extra >= STEP && lines.length) giveTo(lines, extra, amounts)
    need = 0
  }

  const rows = budget.map((line) => ({
    line,
    type: line.type === 'fixed' || line.type === 'savings' ? line.type : 'variable',
    before: before[line.category],
    after: Math.round(amounts[line.category]),
  }))
  return { rows, planned: sum(rows.map((r) => r.after)), plannedBefore, short: Math.max(0, Math.round(need)) }
}

/** Expected income after a lasting change, adding up to `total`. Returns { salary, extra_income }. */
export function incomeFromNowOn(settings, sources, total) {
  let salary = Math.max(0, Number(settings.salary) || 0)
  let extra = normalizeExtraIncome(settings.extra_income)
  for (const s of sources) {
    if (s.logged === undefined) continue
    if (s.id === 'salary') salary = s.logged
    else if (s.id) extra = extra.map((r) => (r.id === s.id ? { ...r, amount: s.logged } : r))
    else if (clean(s.label) === 'salary') salary = s.logged
    else extra = [...extra, { ...createExtraIncomeRow(extra), label: s.label, amount: s.logged }]
  }
  // Whatever was typed instead of the logged total goes on the salary, then on the rest.
  let rest = Math.round(total - salary - sum(extra.map((r) => r.amount)))
  const next = Math.max(0, salary + rest)
  rest -= next - salary
  extra = extra.map((r) => {
    if (rest >= 0) return r
    const cut = Math.min(r.amount, -rest)
    rest += cut
    return { ...r, amount: r.amount - cut }
  })
  return { salary: next, extra_income: extra.filter((r) => r.amount > 0 || r.label !== 'Other') }
}

/** Put edited monthly amounts into the budget. Lines you didn't change stay exactly as they were. */
export function applyPlan(budget, amounts, { month, scope }) {
  return budget.map((line) => {
    const amount = Math.max(0, Math.round(Number(amounts[line.category] ?? NaN)))
    if (!Number.isFinite(amount)) return line
    if (scope === 'month') return amount === amountForMonth(line, month) ? line : withMonthOverride(line, month, amount)
    const base = withMonthOverride(line, month, null)
    if (amount === monthlyAverage(line)) return base
    const { period } = normalizeLine(line)
    return withMonthly({ ...base, period_amount: fromMonthly(amount, period) })
  })
}

/** Whether any line has its own amount for this month. */
export const hasOwnPlan = (budget, month) => (budget || []).some((l) => l.months?.[month] !== undefined)

/** Put every line back on the usual plan for one month. */
export const usualPlan = (budget, month) => budget.map((l) => withMonthOverride(l, month, null))

/** Average spent a month per category over the months that have anything logged. */
export function usualSpending(expenses, beforeMonth) {
  const past = (expenses || []).filter((e) => String(e.date).slice(0, 7) < beforeMonth)
  const months = new Set(past.map((e) => String(e.date).slice(0, 7))).size
  const out = {}
  for (const e of past) out[e.category] = (out[e.category] || 0) + amountOf(e)
  for (const k of Object.keys(out)) out[k] = Math.round(out[k] / months)
  return out
}

/** Income for a budget view, month by month: what's logged (plus still expected) where there is any. */
export function incomeForRange(settings, entries, range, currentMonth) {
  const months = Object.entries(range.daysByMonth)
  const days = sum(months.map(([, d]) => d))
  const expected = incomeSummary(settings).total
  const perMonth = months.map(([month, d]) => {
    const mine = (entries || []).filter((e) => String(e.date).slice(0, 7) === month)
    const { projected } = projectedIncome(settings, mine, { month, currentMonth })
    return { amount: projected || expected, days: d }
  })
  if (range.view === 'week') return range.monthsWorth * sum(perMonth.map((m) => (m.amount * m.days) / days))
  return sum(perMonth.map((m) => m.amount))
}
