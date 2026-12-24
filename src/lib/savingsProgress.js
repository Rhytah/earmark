/** Pure maths for savings goals (no database). */

function monthsBetween(fromStr, toStr) {
  const [fy, fm, fd] = fromStr.split('-').map(Number)
  const [ty, tm, td] = toStr.split('-').map(Number)
  return (ty - fy) * 12 + (tm - fm) + (td - fd) / 30
}

function addMonths(dateStr, months) {
  const [y, m] = dateStr.split('-').map(Number)
  const d = new Date(y, m - 1 + Math.ceil(months), 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/**
 * Where a goal stands.
 *   saved, remaining, pct (0–100)
 *   monthlyNeeded: to hit target_date (null without a date, or once reached)
 *   pace: average saved per month over the last 3 months
 *   eta: 'YYYY-MM' it would be reached at that pace (null if no pace or reached)
 *   status: 'done' | 'on_track' | 'behind' | 'overdue' | 'no_date'
 */
export function goalProgress(goal, contributions, today = new Date().toISOString().slice(0, 10)) {
  const target = Number(goal.target) || 0
  const saved = Math.max(0, (contributions || []).reduce((s, c) => s + (Number(c.amount) || 0), 0))
  const remaining = Math.max(0, target - saved)
  const pct = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0

  const [y, m] = today.split('-').map(Number)
  const since = new Date(y, m - 4, 1)
  const sinceStr = `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, '0')}-01`
  const recent = (contributions || []).filter((c) => c.date >= sinceStr && c.date <= today)
  const pace = Math.max(0, recent.reduce((s, c) => s + (Number(c.amount) || 0), 0) / 3)

  let monthlyNeeded = null
  let status = 'no_date'
  if (remaining === 0) status = 'done'
  else if (goal.target_date) {
    const left = monthsBetween(today, goal.target_date)
    if (left <= 0) status = 'overdue'
    else {
      monthlyNeeded = Math.ceil(remaining / Math.max(1, left))
      status = pace >= monthlyNeeded * 0.95 ? 'on_track' : 'behind'
    }
  }
  const eta = remaining > 0 && pace > 0 ? addMonths(today, remaining / pace) : null
  return { saved, remaining, pct, monthlyNeeded, pace: Math.round(pace), eta, status }
}

export const GOAL_STATUS = {
  done: { label: 'Reached', color: 'var(--green)' },
  on_track: { label: 'On track', color: 'var(--green)' },
  behind: { label: 'Behind', color: 'var(--amber)' },
  overdue: { label: 'Past its date', color: 'var(--red)' },
  no_date: { label: 'No deadline', color: 'var(--muted)' },
}
