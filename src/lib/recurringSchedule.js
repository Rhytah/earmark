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

/** The date to log a payment on: the due date, or today when it's paid ahead of time. */
export function paidOn(item, today = new Date()) {
  const now = toDateStr(today)
  return item.next_due > now ? now : item.next_due
}

function atHour(dateStr, hour) {
  const { y, m, d } = parse(dateStr)
  return new Date(y, m - 1, d, hour, 0, 0, 0)
}

function addDays(dateStr, n) {
  const { y, m, d } = parse(dateStr)
  return toDateStr(new Date(y, m - 1, d + n))
}

function namesText(names) {
  if (names.length <= 3) return names.join(', ')
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
}

/**
 * Reminders to book on the phone ahead of time, for bills you pay yourself (auto-logged
 * items need nothing from you). Each future occurrence inside `horizonDays` gets a heads-up
 * `remind_days_before` days early and one on the day, at `hour` local time. An overdue bill
 * gets one nudge the next morning. Reminders firing at the same moment are merged into one,
 * and the list is capped (iOS keeps at most 64 pending).
 */
export function planBillReminders(items, now = new Date(), { hour = 9, horizonDays = 60, max = 48 } = {}) {
  const today = toDateStr(now)
  const horizon = addDays(today, horizonDays)
  const slots = new Map()
  const add = (dateStr, kind, item) => {
    const at = atHour(dateStr, hour)
    if (at <= now) return
    const key = `${at.getTime()}|${kind}`
    if (!slots.has(key)) slots.set(key, { at, kind, names: [], due: dateStr })
    slots.get(key).names.push(item.name)
  }

  for (const item of items || []) {
    if (!item.active || item.auto_log || item.kind === 'income' || !item.next_due) continue
    if (item.next_due < today) {
      add(addDays(today, 1), 'overdue', item)
      continue
    }
    const base = Number(item.period_index) || 0
    for (let k = 0; k < 120; k++) {
      const due = item.anchor_date ? dueDate(item.anchor_date, item.frequency, base + k) : k === 0 ? item.next_due : null
      if (!due || due > horizon) break
      if (due < item.next_due) continue
      const early = Number(item.remind_days_before) || 0
      if (early > 0) add(addDays(due, -early), `soon:${early}`, item)
      add(due, 'today', item)
    }
  }

  return [...slots.values()]
    .sort((a, b) => a.at - b.at || (b.kind === 'overdue') - (a.kind === 'overdue'))
    .slice(0, max)
    .map(({ at, kind, names }) => {
      const many = names.length > 1
      if (kind === 'overdue') {
        return { at, title: many ? 'Bills overdue' : `${names[0]} is overdue`, body: `${namesText(names)}. Tap to mark paid or skip.` }
      }
      if (kind === 'today') {
        return { at, title: many ? 'Bills due today' : `${names[0]} is due today`, body: `${namesText(names)}. Tap to mark paid.` }
      }
      const days = Number(kind.split(':')[1])
      const when = days === 1 ? 'tomorrow' : `in ${days} days`
      return { at, title: many ? `Bills due ${when}` : `${names[0]} is due ${when}`, body: `${namesText(names)}. Tap to see your bills.` }
    })
}
