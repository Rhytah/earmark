import { amountForRange, withMonthly } from './budgetPeriods'

export const BUDGET_GROUPS = [
  { id: 'fixed', label: 'Bills & fixed costs', hint: 'Rent, fees, subscriptions: the same every time' },
  { id: 'variable', label: 'Everyday spending', hint: 'Food, transport, going out: changes week to week' },
  { id: 'savings', label: 'Savings', hint: 'Money you put away on purpose' },
]

const LINE_COLORS = ['#ff8c5a', '#38bdf8', '#ffb347', '#a78bfa', '#f472b6', '#3dbe7a', '#5b8cff', '#facc15', '#2dd4bf', '#f87171']

/** A colour no other line uses yet, for a new line. */
export const nextLineColor = (used = []) => LINE_COLORS.find((c) => !used.includes(c)) || LINE_COLORS[0]

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()

/** Why a line can't be deleted (it's linked to something), or null. Personal settings only. */
export function lineInUse(settings, name) {
  if (same(settings?.emergency_category, name)) return `It's your emergency fund line, used by Goals.`
  if (same(settings?.investments_category, name)) return `It's your investments line, used by Goals and Investments.`
  const tracker = (settings?.trackers || []).find((t) => same(t.budget_category, name))
  if (tracker) return `Your “${tracker.label}” tracker counts against it.`
  return null
}

/** After renaming a line, point everything that named it at the new name. */
export function renameBudgetReferences(settings, from, to) {
  if (!from || same(from, to)) return settings
  const swap = (v) => (same(v, from) ? to : v)
  return {
    ...settings,
    emergency_category: swap(settings.emergency_category),
    investments_category: swap(settings.investments_category),
    gym_category: swap(settings.gym_category),
    trackers: (settings.trackers || []).map((t) => ({ ...t, budget_category: swap(t.budget_category) })),
  }
}

/**
 * Put one edited line into the budget. `original` is the line's old name, or null for a new line.
 * Returns { budget } or { error }.
 */
export function upsertLine(budget, original, line) {
  const name = String(line?.category || '').trim()
  if (!name) return { error: 'Give the line a name.' }
  if (!(Number(line.period_amount) >= 0)) return { error: 'Enter an amount.' }
  const clash = budget.find((b) => same(b.category, name) && !same(b.category, original))
  if (clash) return { error: `You already have a “${clash.category}” line.` }
  const saved = withMonthly({ ...line, category: name, period_amount: Number(line.period_amount) || 0 })
  const i = original === null ? -1 : budget.findIndex((b) => same(b.category, original))
  const next = [...budget]
  if (i === -1) next.push(saved)
  else {
    const { months: _months, ...old } = budget[i]
    next[i] = { ...old, ...saved }
  }
  return { budget: next }
}

/**
 * A category typed while logging an expense. Returns { existing } with the line's own name
 * when the budget already has it (any case), or { line } to add as a monthly line.
 */
export function newCategoryLine(budget, { name, type = 'variable', amount = 0 }) {
  const category = String(name || '').trim()
  const match = budget.find((b) => same(b.category, category))
  if (match) return { existing: match.category }
  return {
    line: { category, type, color: nextLineColor(budget.map((b) => b.color)), period: 'month', period_amount: Number(amount) || 0 },
  }
}

export function removeLine(budget, name) {
  if (budget.length <= 1) return { error: 'Keep at least one budget line.' }
  return { budget: budget.filter((b) => !same(b.category, name)) }
}

/**
 * Everything the Budget page shows for one view (week / month / quarter / year).
 * `spentByCategory` is a map of category → spent in the range.
 */
export function buildBudgetView({ budget, range, spentByCategory = {}, income = 0 }) {
  const names = new Set((budget || []).map((b) => b.category))
  const groups = BUDGET_GROUPS.map((g) => ({ ...g, lines: [], planned: 0, spent: 0 }))
  const byId = Object.fromEntries(groups.map((g) => [g.id, g]))

  for (const line of budget || []) {
    const planned = amountForRange(line, range)
    const spent = Math.round(spentByCategory[line.category] || 0)
    const group = byId[line.type] || byId.variable
    group.lines.push({
      line,
      planned,
      spent,
      left: planned - spent,
      over: spent > planned && planned > 0,
      pct: planned > 0 ? Math.min(100, Math.round((spent / planned) * 100)) : spent > 0 ? 100 : 0,
    })
    group.planned += planned
    group.spent += spent
  }

  const offBudget = Object.entries(spentByCategory)
    .filter(([cat, amt]) => !names.has(cat) && amt > 0)
    .map(([category, spent]) => ({ category, spent: Math.round(spent) }))
    .sort((a, b) => b.spent - a.spent)
  const offBudgetTotal = offBudget.reduce((s, r) => s + r.spent, 0)

  const planned = groups.reduce((s, g) => s + g.planned, 0)
  const spent = groups.reduce((s, g) => s + g.spent, 0) + offBudgetTotal
  return {
    groups: groups.filter((g) => g.lines.length),
    planned,
    spent,
    income: Math.round(income),
    unplanned: Math.round(income) - planned,
    offBudget,
    offBudgetTotal,
  }
}
