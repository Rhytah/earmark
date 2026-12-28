/**
 * Reminders for things you planned: items to refill, and money to set aside.
 * Pure helpers; components/PlanReminderRunner.jsx books and shows them.
 */
import { stateLabel } from './budgetItemText'
import { addDays, lastsDays } from './budgetItems'
import { amountForMonth } from './budgetPeriods'
import { withSetAside } from './setAside'

const HOUR = 9
/** With 48 bill reminders at most, these stay under the 64 an iPhone keeps. */
const MAX_NOTES = 14
const pad = (n) => String(n).padStart(2, '0')
const localDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const at9 = (date) => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d, HOUR)
}
const fmt = (n) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n)
const names = (list) => (list.length <= 3 ? list.join(', ') : `${list.slice(0, 3).join(', ')} and ${list.length - 3} more`)

/** Your choices for these reminders, saved with the other tracking reminders. On unless switched off. */
export function planReminderPrefs(raw) {
  return {
    refills: raw?.refills !== false,
    savings: raw?.savings !== false,
    // Day of the month; 28 at most, so every month has it.
    savings_day: Math.min(28, Math.max(1, Math.round(Number(raw?.savings_day)) || 28)),
  }
}

/** Items that ran out or soon will, from trackBudgetItems. */
export const refillsDue = (rows) => (rows || []).filter((r) => r.state === 'out' || r.state === 'low')

/** Savings lines still short of their plan this month: [{ category, planned, done, left }]. */
export function savingsToGo({ budget, month, expenses = [], moves = [] }) {
  const logged = {}
  for (const e of expenses) logged[e.category] = (logged[e.category] || 0) + (Number(e.amount) || 0)
  const done = withSetAside(logged, moves)
  return (budget || [])
    .filter((l) => l.type === 'savings')
    .map((l) => {
      const planned = amountForMonth(l, month)
      const have = Math.round(done[l.category] || 0)
      return { category: l.category, planned, done: have, left: planned - have }
    })
    .filter((r) => r.left > 0)
}

const total = (rows) => rows.reduce((s, r) => s + r.left, 0)
const savingsText = (rows) => ({
  title: `UGX ${fmt(total(rows))} to set aside`,
  body: `${names(rows.map((r) => r.category))}. Tap to set it aside.`,
  route: '/goals',
})

/**
 * Notifications to book ahead, soonest first: [{ at, title, body, route }].
 * An item gets one the day before it runs out and one on the day. Savings get one on
 * your chosen day, this month if there's still some to go, and next month.
 */
export function planNotes({ rows = [], budget = [], toGo = [], config, now = new Date() }) {
  const slots = new Map()
  const add = (date, kind, name) => {
    if (at9(date) <= now) return
    const key = `${date}|${kind}`
    if (!slots.has(key)) slots.set(key, { at: at9(date), kind, names: [] })
    slots.get(key).names.push(name)
  }
  if (config.refills) {
    for (const r of rows) {
      if (!r.runsOut || r.state === 'out') continue
      if (lastsDays(r.item) > 2) add(addDays(r.runsOut, -1), 'tomorrow', r.item.name)
      add(r.runsOut, 'today', r.item.name)
    }
  }
  const notes = [...slots.values()].map(({ at, kind, names: list }) => ({
    at,
    title: list.length > 1 ? `${list.length} items run out ${kind}` : `${list[0]} runs out ${kind}`,
    body: `${names(list)}. Tap to see what to refill.`,
    route: '/budget',
  }))

  if (config.savings) {
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1)
    const months = [
      [localDay(now).slice(0, 7), toGo],
      [localDay(next).slice(0, 7), savingsToGo({ budget, month: localDay(next).slice(0, 7) })],
    ]
    for (const [month, list] of months) {
      const at = at9(`${month}-${pad(config.savings_day)}`)
      if (list.length && at > now) notes.push({ at, ...savingsText(list) })
    }
  }
  return notes.sort((a, b) => a.at - b.at).slice(0, MAX_NOTES)
}

/** What a browser shows once a day while Earmark is open, or null. */
export function noteForToday({ rows = [], toGo = [], config, now = new Date() }) {
  const out = config.refills ? rows.filter((r) => r.state === 'out') : []
  // Not every day for something you've stopped buying.
  const fresh = out.filter((r) => r.runsOut && r.runsOut >= addDays(localDay(now), -2))
  if (fresh.length) {
    return {
      title: fresh.length > 1 ? `${fresh.length} items to refill` : `${fresh[0].item.name}: ${stateLabel(fresh[0]).toLowerCase()}`,
      body: `${names(fresh.map((r) => r.item.name))}. Tap to see what to refill.`,
      route: '/budget',
    }
  }
  if (config.savings && toGo.length && now.getDate() === config.savings_day) return savingsText(toGo)
  return null
}
