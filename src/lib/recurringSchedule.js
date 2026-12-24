/** Pure scheduling helpers for recurring bills (no database), shared by UI and tests. */

export const FREQUENCIES = [
  { value: 'weekly', label: 'Every week' },
  { value: 'monthly', label: 'Every month' },
  { value: 'quarterly', label: 'Every 3 months' },
  { value: 'yearly', label: 'Every year' },
]

function pad(n) {
  return String(n).padStart(2, '0')
}

function toDateStr(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function parse(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return { y, m, d }
}

/**
 * Due date of occurrence `index` (0 = the anchor). Same rule as the database's
 * recurring_due_date: months clamp to the last day ("31st" → Feb 28, then Mar 31).
 */
export function dueDate(anchor, frequency, index) {
  const { y, m, d } = parse(anchor)
  if (frequency === 'weekly') return toDateStr(new Date(y, m - 1, d + 7 * index))
  const months = frequency === 'monthly' ? index : frequency === 'quarterly' ? 3 * index : 12 * index
  const total = m - 1 + months
  const year = y + Math.floor(total / 12)
  const month = ((total % 12) + 12) % 12
  const lastDay = new Date(year, month + 1, 0).getDate()
  return toDateStr(new Date(year, month, Math.min(d, lastDay)))
}

/** Whole days from `today` to `dateStr` (negative = overdue). */
export function daysUntil(dateStr, today = new Date()) {
  const { y, m, d } = parse(dateStr)
  const due = Date.UTC(y, m - 1, d)
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((due - now) / 86_400_000)
}

/**
 * Split active items into overdue / due soon (within each item's reminder window) / later,
 * each sorted by due date.
 */
export function groupBills(items, today = new Date()) {
  const groups = { overdue: [], soon: [], later: [] }
  for (const item of items || []) {
    if (!item.active) continue
    const days = daysUntil(item.next_due, today)
    const row = { ...item, days }
    if (days < 0) groups.overdue.push(row)
    else if (days <= item.remind_days_before) groups.soon.push(row)
    else groups.later.push(row)
  }
  for (const list of Object.values(groups)) list.sort((a, b) => a.next_due.localeCompare(b.next_due))
  return groups
}

/** Roughly what an item costs per month, for totals. */
export function monthlyEquivalent(item) {
  const amount = Number(item.amount) || 0
  if (item.frequency === 'weekly') return (amount * 52) / 12
  if (item.frequency === 'quarterly') return amount / 3
  if (item.frequency === 'yearly') return amount / 12
  return amount
}

export function dueLabel(days) {
  if (days < -1) return `${-days} days overdue`
  if (days === -1) return 'Due yesterday'
  if (days === 0) return 'Due today'
  if (days === 1) return 'Due tomorrow'
  return `Due in ${days} days`
}
