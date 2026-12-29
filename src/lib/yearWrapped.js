/**
 * "Wrapped": your year in Earmark, as a handful of figures for the story on Profile.
 * Pure: pass the year's expenses, investment entries and goals.
 */
import { group, itemKey, splitDescription } from './spendingInsights'
import { setAsideMoves, splitMoney } from './setAside'

/** Fewer expenses than this don't make a year worth telling. */
export const MIN_EXPENSES = 10
const DAY = 86_400_000

const pad = (n) => String(n).padStart(2, '0')
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const amountOf = (e) => Number(e.amount) || 0
const sum = (rows) => rows.reduce((s, r) => s + amountOf(r), 0)

/** This year from December on; the rest of the year, the one that just ended. */
export function wrappedYear(today = new Date()) {
  return today.getMonth() === 11 ? today.getFullYear() : today.getFullYear() - 1
}

/** Most days in a row with something logged. `days` are distinct 'YYYY-MM-DD'. */
function longestStreak(days) {
  let best = 0
  let run = 0
  let last = null
  for (const day of [...days].sort()) {
    const at = Date.parse(`${day}T00:00:00Z`)
    run = last != null && at - last === DAY ? run + 1 : 1
    best = Math.max(best, run)
    last = at
  }
  return best
}

/** The weekday (0 = Sunday) with the most expenses, or null when two tie. */
function busiestWeekday(rows) {
  const counts = Array(7).fill(0)
  for (const e of rows) counts[new Date(`${e.date}T12:00:00`).getDay()] += 1
  const count = Math.max(...counts)
  if (counts.filter((n) => n === count).length > 1) return null
  return { day: counts.indexOf(count), count }
}

/**
 * Returns { hasData: false } with too little logged, otherwise
 * {
 *   year, inProgress, total, count, daysLogged, streak, setAside (net, never spending),
 *   months: [{ month: 0-11, spent }] all twelve, topMonth, quietMonth (null without 3 full months),
 *   categories: top 3 [{ category, amount, pct }], favourite: { name, count, amount } | null,
 *   weekday: { day, count } | null, biggest: { name, amount, date }
 * }
 */
export function buildYearWrapped({ expenses = [], transactions = [], goals = [], settings, year, today = new Date() }) {
  const now = isoDate(today)
  const start = `${year}-01-01`
  // Leave out anything entered ahead of time.
  const end = now < `${year}-12-31` ? now : `${year}-12-31`
  const rows = expenses.filter((e) => amountOf(e) > 0 && e.date >= start && e.date <= end)
  const moves = setAsideMoves({ transactions, goals, settings, start, end })
  const { spending, spent, setAside } = splitMoney({ expenses: rows, moves, settings })
  if (spending.length < MIN_EXPENSES) return { hasData: false, year }

  const months = Array.from({ length: 12 }, (_, month) => ({
    month,
    spent: sum(spending.filter((e) => Number(e.date.slice(5, 7)) === month + 1)),
  }))
  const topMonth = months.reduce((a, m) => (m.spent > a.spent ? m : a))
  // The first month logged and the one still going may be partial, so they can't be the quietest.
  const active = months.filter((m) => m.spent > 0)
  const full = active.slice(1).filter((m) => now > `${year}-${pad(m.month + 1)}-31`)
  const quietest = full.length >= 3 ? full.reduce((a, m) => (m.spent < a.spent ? m : a)) : null

  const categories = group(spending, (e) => e.category, (e) => e.category)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 3)
    .map((c) => ({ category: c.label, amount: c.amount, pct: Math.round((c.amount / spent) * 100) }))

  const named = spending.map((e) => ({ ...e, ...splitDescription(e.description) }))
  const often = group(named, (e) => itemKey(e.item), (e) => e.item).sort((a, b) => b.count - a.count || b.amount - a.amount)[0]

  const biggest = spending.reduce((a, e) => (amountOf(e) > amountOf(a) ? e : a))
  const days = new Set(rows.map((e) => e.date))

  return {
    hasData: true,
    year,
    inProgress: now <= `${year}-12-31`,
    total: spent,
    count: spending.length,
    daysLogged: days.size,
    streak: longestStreak(days),
    setAside,
    months,
    topMonth,
    quietMonth: quietest && quietest.month !== topMonth.month ? quietest : null,
    categories,
    favourite: often?.count >= 3 ? { name: often.label, count: often.count, amount: often.amount } : null,
    weekday: busiestWeekday(spending),
    biggest: { name: splitDescription(biggest.description).item || biggest.category, amount: amountOf(biggest), date: biggest.date },
  }
}
