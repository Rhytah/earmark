/**
 * "What can I spend today / this week?" — spreads what is left of the month's
 * income evenly over the days still to go. Pure, so it is easy to test.
 */

const pad = (n) => String(n).padStart(2, '0')
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const isCurrentMonth = (month, today) => month === `${today.getFullYear()}-${pad(today.getMonth() + 1)}`

/** First and last day of this week (Monday–Sunday), clipped to this month. */
function weekInMonth(today, daysInMonth) {
  const monday = today.getDate() - ((today.getDay() + 6) % 7)
  return { start: Math.max(1, monday), end: Math.min(daysInMonth, monday + 6) }
}

/**
 * Spent today and so far this week, income or not. Null unless `month` is the current one.
 * @returns {null | { day: number, week: number }}
 */
export function spentSoFar({ month, expenses = [], today = new Date() }) {
  if (!isCurrentMonth(month, today)) return null
  const todayStr = isoDate(today)
  const weekStartStr = `${month}-${pad(weekInMonth(today, 31).start)}`
  let day = 0
  let week = 0
  for (const e of expenses) {
    const amt = Number(e.amount) || 0
    if (!e.date || e.date > todayStr) continue
    if (e.date === todayStr) day += amt
    if (e.date >= weekStartStr) week += amt
  }
  return { day, week }
}

/**
 * @param {object} p
 * @param {string} p.month      'YYYY-MM' being viewed
 * @param {number} p.income     the month's income basis
 * @param {number} p.remaining  income − spent − invested (as of now)
 * @param {Array}  p.expenses   the month's expenses ({ date, amount })
 * @param {Date}  [p.today]
 * @returns {null | { day: {budget, spent}, week: {budget, spent, days} }}
 *   null when the month isn't the current one or there is no income to spread.
 */
export function spendingAllowance({ month, income, remaining, expenses = [], today = new Date() }) {
  if (!isCurrentMonth(month, today) || !(income > 0)) return null

  const day = today.getDate()
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()
  const { start: weekStart, end: weekEnd } = weekInMonth(today, daysInMonth)
  const { day: spentToday, week: spentWeek } = spentSoFar({ month, expenses, today })

  // What was left when the day (or week) began, spread over the days from then on.
  const perDayFrom = (leftThen, fromDay) => Math.max(0, leftThen) / (daysInMonth - fromDay + 1)
  const dayBudget = perDayFrom(remaining + spentToday, day)
  const weekDays = weekEnd - weekStart + 1
  const weekBudget = perDayFrom(remaining + spentWeek, weekStart) * weekDays

  return {
    day: { budget: Math.round(dayBudget), spent: spentToday },
    week: { budget: Math.round(weekBudget), spent: spentWeek, days: weekDays },
  }
}

/**
 * The goal worth showing on the dashboard: an open goal closest to done,
 * else the newest open one. Archived and reached goals are skipped.
 */
export function pickTopGoal(goals = [], progressOf) {
  const open = goals
    .filter((g) => !g.archived)
    .map((g) => ({ goal: g, progress: progressOf(g) }))
    .filter((x) => x.progress.status !== 'done')
  if (!open.length) return null
  open.sort((a, b) => b.progress.pct - a.progress.pct || String(b.goal.created_at).localeCompare(String(a.goal.created_at)))
  return open[0]
}
