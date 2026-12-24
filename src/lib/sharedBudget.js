/** Normalise a budget line list (same shape as app_settings.budget). */
export function normalizeBudget(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .map((b) => ({
      category: String(b?.category ?? '').trim().slice(0, 100),
      amount: Math.max(0, Number(b?.amount) || 0),
      type: ['fixed', 'variable', 'savings'].includes(b?.type) ? b.type : 'variable',
      color: /^#[0-9a-f]{6}$/i.test(String(b?.color ?? '')) ? b.color : '#888888',
    }))
    .filter((b) => b.category)
}

/**
 * Settings as seen inside a shared profile: its own budget (or yours, until it has one),
 * and no personal salary: income is what members log in the profile.
 */
export function spaceSettings(personal, space) {
  const budget = normalizeBudget(space?.budget)
  return {
    ...personal,
    budget: budget.length ? budget : personal.budget,
    salary: 0,
    extra_income: [],
  }
}
