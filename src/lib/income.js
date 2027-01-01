export function normalizeExtraIncome(raw) {
  if (!Array.isArray(raw)) return []
  return raw.map((row, i) => ({
    id: String(row?.id || `income-${i + 1}`),
    label: String(row?.label || '').trim() || 'Extra income',
    amount: Math.max(0, Number(row?.amount) || 0),
  }))
}

export function createExtraIncomeRow(existing = []) {
  const ids = new Set(existing.map((r) => r.id))
  let n = existing.length + 1
  let id = `income-${n}`
  while (ids.has(id)) {
    n += 1
    id = `income-${n}`
  }
  return { id, label: 'Side income', amount: 0 }
}

export function incomeSummary(settings) {
  const salary = Math.max(0, Number(settings?.salary) || 0)
  const extraSources = normalizeExtraIncome(settings?.extra_income).filter((r) => r.amount > 0)
  const extraTotal = extraSources.reduce((sum, row) => sum + row.amount, 0)
  return {
    salary,
    extraSources,
    extraTotal,
    total: salary + extraTotal,
  }
}

/**
 * Money moved from last month's leftover into this one. It is income you can
 * spend this month, but not new earnings, so totals and reports leave it out.
 */
export const CARRY_OVER_SOURCE = 'Carried over'
export const isCarryOver = (row) => row?.source === CARRY_OVER_SOURCE

/** Logged earnings (carried-over leftovers excluded). */
export function sumLoggedIncome(entries) {
  return (entries || []).reduce((sum, row) => (isCarryOver(row) ? sum : sum + Number(row.amount || 0)), 0)
}

export function sumCarriedOver(entries) {
  return (entries || []).reduce((sum, row) => (isCarryOver(row) ? sum + Number(row.amount || 0) : sum), 0)
}

export function incomeSourceOptions(settings) {
  const sources = ['Salary']
  for (const row of normalizeExtraIncome(settings?.extra_income)) {
    const label = row.label?.trim()
    if (label && !sources.includes(label)) sources.push(label)
  }
  if (!sources.includes('Other')) sources.push('Other')
  return sources
}

export function monthIncomeView(settings, loggedEntries) {
  const expected = incomeSummary(settings)
  const logged = sumLoggedIncome(loggedEntries)
  const carried = sumCarriedOver(loggedEntries)
  return {
    ...expected,
    logged,
    carried,
    // What you have to spend: earnings once they're logged, plus last month's carried leftover.
    // Expected income (`total`) is only for planning; it is never money to spend.
    basis: logged + carried,
    hasLogged: logged > 0,
  }
}

export function totalMonthlyIncome(settings) {
  return incomeSummary(settings).total
}
