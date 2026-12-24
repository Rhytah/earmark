/**
 * Turn everyone's net position into the fewest payments that settle it.
 * balances: [{ user_id, net }]   net > 0: is owed money; net < 0: owes.
 * Returns [{ from, to, amount }], amounts rounded to whole shillings; tiny leftovers ignored.
 */
export function settlePlan(balances, { tolerance = 1 } = {}) {
  const creditors = []
  const debtors = []
  for (const b of balances || []) {
    const net = Math.round(Number(b.net) || 0)
    if (net > tolerance) creditors.push({ id: b.user_id, left: net })
    else if (net < -tolerance) debtors.push({ id: b.user_id, left: -net })
  }
  // Largest first keeps the number of payments down.
  creditors.sort((a, b) => b.left - a.left || String(a.id).localeCompare(String(b.id)))
  debtors.sort((a, b) => b.left - a.left || String(a.id).localeCompare(String(b.id)))

  const plan = []
  let c = 0
  let d = 0
  while (c < creditors.length && d < debtors.length) {
    const amount = Math.min(creditors[c].left, debtors[d].left)
    if (amount > tolerance) plan.push({ from: debtors[d].id, to: creditors[c].id, amount })
    creditors[c].left -= amount
    debtors[d].left -= amount
    if (creditors[c].left <= tolerance) c += 1
    if (debtors[d].left <= tolerance) d += 1
  }
  return plan
}

/**
 * Shares for a custom split typed in the form: { userId: '12000' } → numbers, plus
 * how far they are from the expense amount (0 = adds up).
 */
export function customShareTotals(shares, amount) {
  const clean = {}
  let total = 0
  for (const [id, raw] of Object.entries(shares || {})) {
    const n = Number(String(raw).replace(/,/g, ''))
    if (Number.isFinite(n) && n > 0) {
      clean[id] = n
      total += n
    }
  }
  return { shares: clean, total, diff: (Number(amount) || 0) - total }
}

/** Equal shares of amount among ids, in whole shillings; the first ids absorb the remainder. */
export function equalShares(amount, ids) {
  const n = ids.length
  if (!n) return {}
  const total = Math.round(Number(amount) || 0)
  const base = Math.floor(total / n)
  let rest = total - base * n
  const out = {}
  for (const id of ids) {
    out[id] = base + (rest > 0 ? 1 : 0)
    if (rest > 0) rest -= 1
  }
  return out
}

/** Split form state for an existing expense (or a new one: no expense). */
export function splitStateFrom(expense) {
  const split = expense?.split
  return {
    paid_by: expense?.paid_by ?? null,
    mode: split?.mode === 'custom' || split?.mode === 'none' ? split.mode : 'equal',
    shares:
      split?.mode === 'custom'
        ? Object.fromEntries(Object.entries(split.shares || {}).map(([k, v]) => [k, String(v)]))
        : {},
  }
}

/**
 * Columns to save for a shared expense's split, or an error message.
 * An unchanged equal split keeps its recorded members (sent back as-is).
 */
export function splitPayload(state, amount, { userId, initial = null } = {}) {
  const paid_by = state.paid_by && state.paid_by !== userId ? state.paid_by : null
  if (state.mode === 'none') return { paid_by, split: { mode: 'none' } }
  if (state.mode === 'custom') {
    const { shares, diff } = customShareTotals(state.shares, amount)
    if (!Object.keys(shares).length) return { error: 'Give at least one person a share' }
    if (Math.abs(diff) > 1) return { error: 'The shares must add up to the amount' }
    return { paid_by, split: { mode: 'custom', shares } }
  }
  const keep = initial?.split?.mode === 'equal' && Array.isArray(initial.split.members)
  return { paid_by, split: keep ? initial.split : { mode: 'equal' } }
}
