import { normalizeItems } from './budgetItems'
import { withMonthly } from './budgetPeriods'

/** Normalise a budget line list (same shape as app_settings.budget, periods included). */
export function normalizeBudget(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .map((b) => {
      const { period, period_amount, timing, due_months, amount } = withMonthly({
        amount: Math.max(0, Number(b?.amount) || 0),
        period: b?.period,
        period_amount: b?.period_amount,
        timing: b?.timing,
        due_months: b?.due_months,
      })
      const items = normalizeItems(b?.items)
      return {
        category: String(b?.category ?? '').trim().slice(0, 100),
        amount,
        type: ['fixed', 'variable', 'savings'].includes(b?.type) ? b.type : 'variable',
        color: /^#[0-9a-f]{6}$/i.test(String(b?.color ?? '')) ? b.color : '#888888',
        period,
        period_amount,
        timing,
        due_months,
        ...(items.length ? { items } : {}),
      }
    })
    .filter((b) => b.category)
}

/** Budget lines without what follows your own money: tracked items and one-month amounts. */
export function withoutItems(budget) {
  return (budget || []).map((line) => {
    if (!line.items && !line.months) return line
    const copy = { ...line }
    delete copy.items
    delete copy.months
    return copy
  })
}

/**
 * Settings as seen inside a shared profile: its own budget (or yours, until it has one),
 * and no personal salary: income is what members log in the profile.
 */
export function spaceSettings(personal, space) {
  const budget = normalizeBudget(space?.budget)
  return {
    ...personal,
    // Your own items follow your own expenses, so they stay out of the shared view.
    budget: budget.length ? budget : withoutItems(personal.budget),
    salary: 0,
    extra_income: [],
  }
}
